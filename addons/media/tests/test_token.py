"""The token that travels to the engine in place of a key."""

import base64
import json
import unittest

from uwu_media.token import LIFETIME_SECONDS, bearer, mint, signature


def decoded(part: str) -> dict:
    return json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4)))


class TokenTest(unittest.TestCase):
    def test_the_signature_is_the_one_the_standard_gives_for_its_own_example(self) -> None:
        # RFC 7515, appendix A.1: the signing input, the key and the signature, as printed there
        signing_input = (
            'eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9'
            '.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ'
        )
        key = base64.urlsafe_b64decode('AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow==')
        self.assertEqual(signature(signing_input, key), 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')

    def test_a_token_says_what_it_is_for_and_expires_a_minute_after_it_was_made(self) -> None:
        header, claims, signed = mint('k' * 40, 'resume', now=1_762_887_600.9).split('.')
        self.assertEqual(decoded(header), {'alg': 'HS256', 'typ': 'JWT'})
        self.assertEqual(decoded(claims), {'sub': 'resume', 'iat': 1_762_887_600, 'exp': 1_762_887_600 + LIFETIME_SECONDS})
        self.assertEqual(LIFETIME_SECONDS, 60)
        self.assertEqual(signed, signature(f'{header}.{claims}', b'k' * 40))

    def test_another_key_signs_differently_and_the_key_is_nowhere_in_the_token(self) -> None:
        one, other = mint('first-key-' * 4, 'run', now=1), mint('other-key-' * 4, 'run', now=1)
        self.assertNotEqual(one.split('.')[2], other.split('.')[2])
        self.assertNotIn('first-key', one)
        self.assertNotIn('first-key', base64.urlsafe_b64decode(one.split('.')[1] + '==').decode())

    def test_it_travels_as_a_bearer_token(self) -> None:
        header = bearer('k' * 40, 'run', now=5)
        self.assertEqual(header, {'authorization': f"Bearer {mint('k' * 40, 'run', now=5)}"})


if __name__ == '__main__':
    unittest.main()
