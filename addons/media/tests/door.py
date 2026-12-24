"""How a test asks the service's door for what it refuses before it reads the body. The headers alone are sent: bytes left
unread as the service closes make Windows reset the connection, now and then before the answer is read, and the test then
fails by chance."""

import http.client
import json

from uwu_media.api import Server
from uwu_media.engine import KEY_HEADER


def declared(server: Server, path: str, length: int, key: str | None) -> tuple[int, dict]:
    """What a POST that says it carries `length` bytes, and sends none, is answered. A service that waits for those bytes
    before it answers runs the test out of time."""
    connection = http.client.HTTPConnection('127.0.0.1', server.server_address[1], timeout=5)
    try:
        connection.putrequest('POST', path)
        if key is not None:
            connection.putheader(KEY_HEADER, key)
        connection.putheader('content-length', str(length))
        connection.endheaders()
        answer = connection.getresponse()
        return answer.status, json.loads(answer.read())
    finally:
        connection.close()
