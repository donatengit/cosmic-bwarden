use crate::cipherstring::CipherString;
use crate::error::{Error, Result};
use crate::locked;
use rsa::pkcs1::EncodeRsaPublicKey as _;
use rsa::pkcs8::EncodePrivateKey as _;

/// The account's RSA-2048 key pair, in the shape registration sends as
/// `keys: { publicKey, encryptedPrivateKey }`.
///
/// Vaultwarden 1.38 made this pair mandatory on registration (it rejects a
/// missing `keys` with "PublicKey and WrappedPrivateKey not found in
/// RequestModel", even for a v1 account). The private key is PKCS#8 DER
/// encrypted with the user's symmetric vault key, matching how
/// `vault::decrypt_org_keys` unwraps it, and the public key is base64 of the
/// PKCS#1 DER encoding Bitwarden clients use.
pub struct AccountKeys {
    pub encrypted_private_key: String,
    pub public_key: String,
}

impl AccountKeys {
    pub fn generate(vault_keys: &locked::Keys) -> Result<Self> {
        let mut rng = rsa::rand_core::OsRng;
        let private_key =
            rsa::RsaPrivateKey::new(&mut rng, 2048).map_err(|source| Error::Rsa { source })?;

        let pkcs8 = private_key
            .to_pkcs8_der()
            .map_err(|source| Error::RsaPkcs8 { source })?;
        let encrypted_private_key =
            CipherString::encrypt_symmetric(vault_keys, pkcs8.as_bytes())?.to_string();

        let public_key = private_key
            .to_public_key()
            .to_pkcs1_der()
            .map_err(|source| Error::RsaPkcs8 {
                source: source.into(),
            })?;

        Ok(Self {
            encrypted_private_key,
            public_key: crate::base64::encode(public_key.as_bytes()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault;
    use rsa::pkcs8::DecodePrivateKey as _;

    fn keys() -> locked::Keys {
        let mut data = locked::Vec::new();
        data.extend((0..64).map(|b| b as u8));
        locked::Keys::new(data)
    }

    fn unpad(bytes: &[u8]) -> &[u8] {
        let pad = usize::from(*bytes.last().expect("non-empty plaintext"));
        let start = bytes.len().checked_sub(pad).expect("valid padding length");
        assert!(bytes[start..].iter().all(|&b| usize::from(b) == pad));
        &bytes[..start]
    }

    #[test]
    fn generated_private_key_decrypts_back_to_the_public_key() {
        let vault_keys = keys();
        let account = AccountKeys::generate(&vault_keys).expect("generate account keys");

        let cipher = CipherString::new(&account.encrypted_private_key)
            .expect("encrypted private key is a cipherstring");
        let plaintext = cipher
            .decrypt_locked_symmetric(&vault_keys)
            .expect("decrypt private key");
        let private_key =
            rsa::RsaPrivateKey::from_pkcs8_der(unpad(plaintext.data())).expect("valid PKCS#8 key");
        let expected = crate::base64::encode(
            private_key
                .to_public_key()
                .to_pkcs1_der()
                .expect("encode public key")
                .as_bytes(),
        );
        assert_eq!(account.public_key, expected);

        let org_keys = vault::decrypt_org_keys(
            &vault_keys,
            Some(&account.encrypted_private_key),
            &std::collections::HashMap::new(),
        )
        .expect("vault accepts wrapped private key");
        assert!(org_keys.is_empty());
    }

    #[test]
    fn wrapped_private_key_unwraps_an_organization_key() {
        use rsa::pkcs1::DecodeRsaPublicKey as _;

        let vault_keys = keys();
        let account = AccountKeys::generate(&vault_keys).expect("generate account keys");
        let public_der = crate::base64::decode(&account.public_key).expect("base64 public key");
        let public_key =
            rsa::RsaPublicKey::from_pkcs1_der(&public_der).expect("valid PKCS#1 public key");

        let mut org_key = locked::Vec::new();
        org_key.extend((0..64).map(|b| (b as u8).wrapping_mul(3)));
        let encrypted = public_key
            .encrypt(
                &mut rsa::rand_core::OsRng,
                rsa::Oaep::new::<sha1::Sha1>(),
                org_key.data(),
            )
            .expect("encrypt org key");
        let protected_org_key = format!("4.{}", crate::base64::encode(encrypted));

        let mut protected_org_keys = std::collections::HashMap::new();
        protected_org_keys.insert("org-id".to_string(), protected_org_key);
        let org_keys = vault::decrypt_org_keys(
            &vault_keys,
            Some(&account.encrypted_private_key),
            &protected_org_keys,
        )
        .expect("decrypt org key with generated account private key");
        assert_eq!(org_keys["org-id"].data(), org_key.data());
    }
}
