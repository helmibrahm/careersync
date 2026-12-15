from time import time

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from google.auth import crypt, jwt

from careersync.google_identity import InvalidIdentity, verify_signed_token


@pytest.fixture(scope="module")
def keypair():
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = (
        private.public_key()
        .public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
        )
        .decode()
    )
    pem = private.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    return crypt.RSASigner.from_string(pem, key_id="fixture"), {"fixture": public}


@pytest.mark.parametrize(
    "condition", ["valid", "expired", "wrong_audience", "wrong_signature", "malformed"]
)
def test_signature_verifier_with_locally_signed_oidc_fixture(keypair, condition):
    signer, certs = keypair
    now = int(time())
    claims = {"iat": now - 30, "exp": now + 30, "aud": "fixture-client"}
    if condition == "expired":
        claims["exp"] = now - 5
    if condition == "wrong_audience":
        claims["aud"] = "other-client"
    token = jwt.encode(signer, claims).decode()
    if condition == "wrong_signature":
        head, payload, signature = token.split(".")
        token = ".".join(
            (head, payload, ("A" if signature[0] != "A" else "B") + signature[1:])
        )
    if condition == "malformed":
        token = "not-a-jwt"
    if condition == "valid":
        assert verify_signed_token(token, certs, "fixture-client") == claims
    else:
        with pytest.raises(InvalidIdentity):
            verify_signed_token(token, certs, "fixture-client")
