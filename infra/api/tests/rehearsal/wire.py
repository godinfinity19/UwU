"""What leaves a container, as the kernel sends it: a line for each TCP connection it opens, one for the first byte each
carries, and one for each request it sends unsealed. Run inside the container's network by wire.mjs. It only listens, and
of a request it says the method and the path alone, never what follows them.
"""
import ipaddress
import json
import re
import socket

EVERY_PROTOCOL = 3
OUTGOING = 4
TCP = 6
SYN, ACK = 0x02, 0x10
REQUEST = re.compile(rb"(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) ([^ ?]{1,200})")


def carried(packet: bytes) -> tuple[str, bytes] | None:
    """Where an IP packet goes and the TCP segment in it, or None for one that carries none."""
    if packet[0] >> 4 == 4 and packet[9] == TCP:
        length = int.from_bytes(packet[2:4])
        return str(ipaddress.ip_address(packet[16:20])), packet[(packet[0] & 15) * 4 : length]
    if packet[0] >> 4 == 6 and packet[6] == TCP:
        return str(ipaddress.ip_address(packet[24:40])), packet[40:]
    return None


def say(**line: object) -> None:
    print(json.dumps(line), flush=True)


def main() -> None:
    wire = socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(EVERY_PROTOCOL))
    begun: set[tuple[int, str, int]] = set()
    say(listening=True)
    while True:
        packet, (_, _, kind, _, _) = wire.recvfrom(65535)
        found = carried(packet) if kind == OUTGOING else None
        if not found:
            continue
        to, segment = found
        own, port = int.from_bytes(segment[:2]), int.from_bytes(segment[2:4])
        flags, said = segment[13], segment[(segment[12] >> 4) * 4 :]
        where = {"own": own, "to": to, "port": port}
        if flags & SYN and not flags & ACK:
            say(**where, opened=True)
        if said and (own, to, port) not in begun:
            begun.add((own, to, port))
            say(**where, first=said[0])
        if request := REQUEST.match(said):
            say(**where, asked=request.group(0).decode("latin-1"))


main()
