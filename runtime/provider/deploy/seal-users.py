#!/usr/bin/python3 -I
"""Seals the gateway's two users of the hosting provider's API on this machine.

seal-users.py            asks for what the provider gave, tries what each user may do there, seals both

Whoever holds the values types them here, in a terminal of the machine itself, and nowhere else. Nothing typed is shown and
nothing is written but the two sealed credentials. Neither is written before both users could sign in and were found to hold
their own rights and no more: the account owner's sign-in is refused, and so are the two users the wrong way round.
"""
import contextlib
import http.client
import json
import os
import pathlib
import subprocess
import sys
import termios
import urllib.error
import urllib.parse
import urllib.request
import uuid

# Where systemd finds the sealed secrets it hands to a service.
SEALED = pathlib.Path('/etc/credstore.encrypted')
# Where the provider signs a user in, and where it answers one who is signed in.
SIGN_IN = 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'
API = 'https://api.contabo.com'
# The two users, under the names the gateway's service unit asks for them by.
USERS = {'contabo-reader': 'the user that only reads', 'contabo-orderer': 'the user that orders'}
# what the provider answers each of them. An owner reads both, and nothing binds an owner: no role, no ceiling of ours
RIGHTS = {'contabo-reader': {'/v1/users': 403, '/v1/compute/instances': 200},
          'contabo-orderer': {'/v1/users': 403, '/v1/compute/instances': 403}}
# The shortest password taken. Nobody has to remember it, so it can be long.
LEAST_PASSWORD = 16


def leave(why):
    """Ends the program with its reason, before anything was sealed."""
    sys.exit(f'{why} Nothing was sealed.')


@contextlib.contextmanager
def nothing_shown():
    """The terminal shows nothing that is typed until this ends, whatever the question: a paste may hold more than one answer."""
    try:
        before = termios.tcgetattr(sys.stdin)
    except termios.error:
        leave('This is no terminal: what is typed here would show.')
    unseen = [*before]
    unseen[3] &= ~termios.ECHO
    termios.tcsetattr(sys.stdin, termios.TCSAFLUSH, unseen)
    try:
        yield
    except (KeyboardInterrupt, EOFError):
        leave('\nStopped.')
    finally:
        termios.tcsetattr(sys.stdin, termios.TCSAFLUSH, before)


def typed(what):
    """Asks one question. An empty answer ends the program."""
    try:
        value = input(f'{what}: ').strip()
        value.encode()
    except UnicodeError:
        leave('\nWhat was typed holds something that is no letter.')
    print()
    return value or leave('Nothing was typed.')


def ask():
    """Both users as the gateway reads them: the client is the account's, one for both; user and password are their own."""
    print('Nothing you type or paste is shown.')
    client = {'clientId': typed('Client ID'), 'clientSecret': typed('Client Secret')}
    users = {}
    for name, who in USERS.items():
        users[name] = {**client, 'user': typed(f'E-mail of {who}'), 'password': typed(f'Password of {who}')}
        # these two sign in with a password alone
        if len(users[name]['password']) < LEAST_PASSWORD:
            leave(f'The password of {who} is shorter than {LEAST_PASSWORD}: choose a long, generated one at the provider first.')
    if len({user['user'].lower() for user in users.values()}) < len(users):
        leave('The two users need two different addresses.')
    return users


class StaysThere(urllib.request.HTTPRedirectHandler):
    """An answer that sends a password or a token on to another address is a refusal."""

    def redirect_request(self, *_):
        return None


def send(request, who):
    """The provider's number and what it said with it."""
    try:
        with urllib.request.build_opener(StaysThere).open(request, timeout=30) as answer:
            return answer.status, answer.read()
    except urllib.error.HTTPError as refusal:
        return refusal.code, b''
    except (OSError, http.client.HTTPException) as trouble:
        leave(f'No answer from the provider about {who} ({type(trouble).__name__}).')


def sign_in(who, user):
    """Signs a user in and gives back the token that the next questions go with."""
    form = {'grant_type': 'password', 'client_id': user['clientId'], 'client_secret': user['clientSecret'],
            'username': user['user'], 'password': user['password']}
    number, words = send(urllib.request.Request(SIGN_IN, data=urllib.parse.urlencode(form).encode(), method='POST'), who)
    if number != 200:
        leave(f'The provider did not let {who} in ({number}).')
    try:
        return json.loads(words)['access_token']
    except (ValueError, KeyError, TypeError):
        leave(f"The provider's answer about {who} cannot be read.")


def try_rights(name, token):
    """Reads as the user, and changes nothing. Whatever the provider answers but what is right for that user is a no."""
    for path, right in RIGHTS[name].items():
        headers = {'Authorization': f'Bearer {token}', 'x-request-id': str(uuid.uuid4())}
        number, _ = send(urllib.request.Request(f'{API}{path}?page=1&size=1', headers=headers), USERS[name])
        if number != right:
            leave(f'What was typed for {USERS[name]} is another user, or its role is not the one made for it: '
                  f'reading {path} was answered with {number}, and {right} is right.')


def seal(users):
    """Both are sealed beside their places before either is moved there: never one new and one old, nor one half written."""
    os.umask(0o077)  # what is made here is for Root alone
    SEALED.mkdir(exist_ok=True)
    beside = {name: SEALED / f'.{name}.new' for name in users}
    try:
        for name, new in beside.items():
            command = ['/usr/bin/systemd-creds', 'encrypt', f'--name={name}', '-', str(new)]
            subprocess.run(command, input=json.dumps(users[name]).encode(), check=True, timeout=60)
    except (OSError, subprocess.SubprocessError) as trouble:
        for new in beside.values():
            new.unlink(missing_ok=True)
        sys.exit(f'This machine could not seal them ({type(trouble).__name__}). What was sealed before is as it was.')
    for name, new in beside.items():
        new.replace(SEALED / name)
        print(f'{name} is sealed: {users[name]["user"]}')


def main():
    """Asks, tries both users at the provider, and seals them only when both are right."""
    with nothing_shown():
        if os.geteuid() != 0:
            leave('Only Root seals here.')
        users = ask()
    for name, user in users.items():
        try_rights(name, sign_in(USERS[name], user))
    seal(users)


main()
