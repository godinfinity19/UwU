#!/usr/bin/python3 -I
"""Seals the gateway's two users of the hosting provider's API on this machine.

seal-users.py            asks for what the provider gave, tries each user's sign-in, seals both

Whoever holds the values types them here, in a terminal of the machine itself, and nowhere else. Nothing is shown and nothing is
written but the two sealed credentials. Neither is written before both users could sign in.
"""
import getpass
import json
import os
import pathlib
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

SEALED = pathlib.Path('/etc/credstore.encrypted')
SIGN_IN = 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'
USERS = {'contabo-reader': 'the user that only reads', 'contabo-orderer': 'the user that orders'}


def typed(what, *, secret=False):
    value = (getpass.getpass if secret else input)(f'{what}: ').strip()
    if not value:
        sys.exit('Nothing was typed. Nothing was sealed.')
    return value


def ask():
    """Both users as the gateway reads them: the client is the account's, one for both; user and password are their own."""
    client = {'clientId': typed('Client ID'), 'clientSecret': typed('Client Secret (not shown)', secret=True)}
    users = {}
    for name, who in USERS.items():
        user = typed(f'E-mail of {who}')
        users[name] = {**client, 'user': user, 'password': typed(f'Password of {who} (not shown)', secret=True)}
    if len({user['user'].lower() for user in users.values()}) < len(users):
        sys.exit('The two users need two different addresses. Nothing was sealed.')
    return users


class StaysThere(urllib.request.HTTPRedirectHandler):
    """An answer that sends a password on to another address is a refusal."""

    def redirect_request(self, *_):
        return None


def sign_in(who, user):
    form = {'grant_type': 'password', 'client_id': user['clientId'], 'client_secret': user['clientSecret'],
            'username': user['user'], 'password': user['password']}
    request = urllib.request.Request(SIGN_IN, data=urllib.parse.urlencode(form).encode(), method='POST')
    try:
        with urllib.request.build_opener(StaysThere).open(request, timeout=30) as answer:
            signed_in = 'access_token' in json.load(answer)
    except urllib.error.HTTPError as refusal:
        sys.exit(f'The provider did not let {who} in ({refusal.code}). Nothing was sealed.')
    except OSError as trouble:
        sys.exit(f'No answer from the provider ({type(trouble).__name__}). Nothing was sealed.')
    except ValueError:
        signed_in = False
    if not signed_in:
        sys.exit(f"The provider's answer about {who} cannot be read. Nothing was sealed.")


def seal(name, user):
    # sealed beside its place and moved there whole: a credential is never half written
    new = SEALED / f'.{name}.new'
    command = ['/usr/bin/systemd-creds', 'encrypt', f'--name={name}', '-', str(new)]
    subprocess.run(command, input=json.dumps(user).encode(), check=True, timeout=60)
    new.replace(SEALED / name)


def main():
    if os.geteuid() != 0:
        sys.exit('Only Root seals here.')
    users = ask()
    for name, user in users.items():
        sign_in(USERS[name], user)
    os.umask(0o077)  # what is made here is for Root alone
    SEALED.mkdir(exist_ok=True)
    for name, user in users.items():
        seal(name, user)
        print(f'{name} is sealed.')


main()
