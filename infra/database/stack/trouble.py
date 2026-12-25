#!/usr/bin/python3 -I
"""A mail from the company's mailbox to itself: a unit on this server failed. trouble.py <unit>

It says which, when, and the last lines the unit wrote, which hold no secret. A unit asks for it with OnFailure=."""
import email.message
import pathlib
import re
import smtplib
import ssl
import subprocess
import sys

HOME = pathlib.Path(__file__).resolve().parent


def main(unit):
    settings = dict(line.split('=', 1) for line in (HOME / 'settings.env').read_text(encoding='utf-8').splitlines() if re.match(r'[A-Z_]+=', line))
    host, box = settings.get('ALERT_HOST') or settings.get('MAIL_HOST'), settings['MAIL_USER']
    if not host:
        sys.exit('no mail host in the settings: nobody was told')
    password = subprocess.run(['systemd-creds', 'decrypt', '--quiet', '--name=SUPPORT_MAIL_PASSWORD', '/etc/uwu-secrets/SUPPORT_MAIL_PASSWORD', '-'], capture_output=True, text=True, check=True).stdout
    lines = subprocess.run(['journalctl', '-u', unit, '-n', '20', '--no-pager', '-o', 'short-iso'], capture_output=True, text=True).stdout
    letter = email.message.EmailMessage()
    letter['Subject'], letter['From'], letter['To'] = f'Server: {unit} failed', box, box
    letter.set_content(f'{unit} failed on the company server.\n\n{lines}')
    with smtplib.SMTP_SSL(host, 465, timeout=30, context=ssl.create_default_context()) as post:
        post.login(box, password)
        post.send_message(letter)
    print(f'told {box}')


if len(sys.argv) != 2 or not re.fullmatch(r'[\w@.-]{1,80}', sys.argv[1]):
    sys.exit(__doc__)
main(sys.argv[1])
