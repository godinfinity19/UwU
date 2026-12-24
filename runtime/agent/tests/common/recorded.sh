#!/bin/sh
# Stands in for a program of the host (`program.rs`): it writes down its arguments beside itself, then does what the
# test left there for it. It is linked and never written by a test, since a file open for writing cannot be run.
echo "$@" >> "$0.asked"
. "$0.answer"
