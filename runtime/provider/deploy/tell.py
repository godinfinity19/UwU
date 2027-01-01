#!/usr/bin/python3 -I
"""What the provider gateway did, in the company's mailbox.

tell.py record <record> <mark>   each line of the record after the mark, in words; the mark then moves
tell.py failed <unit>            the last words of a unit that failed
"""
import os
import pathlib
import re
import subprocess
import sys

# Puts the record into words, as the user it belongs to.
GATEWAY, ITS_USER = '/usr/local/bin/uwu-provider', 'uwu-provider'
# The server's own way of sending a mail. It takes 20,000 characters and a subject of 150.
MAIL = '/opt/uwu/data/trouble.py'  # takes 20,000 characters and a subject of 150
# What goes into one mail, with some room left.
MOST = 19_000


def answered(command, **how):
    """Runs a program and gives back what it printed. A program that failed ends this one too, so nothing is told by halves."""
    return subprocess.run(command, capture_output=True, text=True, check=True, timeout=120, **how).stdout


def mail(subject, text):
    """Sends one mail to the company's mailbox."""
    subprocess.run([MAIL, subject], input=text, text=True, check=True, timeout=120)


def letters(lines):
    """The lines in as few texts as a mail holds, none of them cut."""
    text = ''
    for line in lines:
        if text and len(text) + len(line) > MOST:
            yield text
            text = ''
        text += line
    if text:
        yield text


def tell_record(record, mark):
    """Mails what the gateway did since the last time, then notes how far that was."""
    place = pathlib.Path(mark)
    known = place.read_text(encoding='ascii').strip() if place.exists() else '-'
    # read by the gateway's own user: a record is never parsed with Root's rights
    said = answered([GATEWAY, 'untold', record, known], user=ITS_USER, group=ITS_USER, extra_groups=[], env={})
    now, *lines = said.splitlines(keepends=True)
    for text in letters(lines):
        mail('Provider gateway: what it did', text)
    # after the mails: what was told twice does less harm than what was never told
    new = place.with_name(place.name + '.new')
    new.write_text(now, encoding='ascii')
    new.replace(place)


def last_words(*of):
    """The last sixty lines of a service in the system's journal."""
    return answered(['/usr/bin/journalctl', '--quiet', '--output=cat', '--lines=60', *of])


def tell_failed(unit):
    """What the run that failed wrote; a unit tried too often fails on a try that never ran, and then what it wrote before."""
    itself = f'_SYSTEMD_UNIT={unit}'
    run = os.environ.get('MONITOR_INVOCATION_ID', '')
    words = last_words(itself, f'_SYSTEMD_INVOCATION_ID={run}') if re.fullmatch('[0-9a-f]{32}', run) else ''
    mail(f'Server: {unit} failed'[:150], (words or last_words(itself) or 'It left no words.\n')[-MOST:])


match sys.argv[1:]:
    case ['record', record, mark]:
        tell_record(record, mark)
    case ['failed', unit]:
        tell_failed(unit)
    case _:
        sys.exit(__doc__)
