#[derive(thiserror::Error, Debug)]
pub enum Error {
    #[error("failed to create block mode decryptor")]
    CreateBlockMode { source: aes::cipher::InvalidLength },

    #[error("failed to create hmac")]
    CreateHmac { source: aes::cipher::InvalidLength },

    #[error("failed to decrypt")]
    Decrypt { source: block_padding::UnpadError },

    #[error("invalid base64")]
    InvalidBase64 { source: base64::DecodeError },

    #[error("invalid cipherstring: {reason}")]
    InvalidCipherString { reason: String },

    #[error("invalid mac")]
    InvalidMac,

    #[error("invalid padding")]
    Padding,

    #[error("failed to decrypt RSA")]
    Rsa { source: rsa::errors::Error },

    #[error("failed to decode RSA PKCS8")]
    RsaPkcs8 { source: rsa::pkcs8::Error },

    #[error("cipherstring type {ty} too old")]
    TooOldCipherStringType { ty: String },

    #[error("unimplemented cipherstring type: {ty}")]
    UnimplementedCipherStringType { ty: String },

    #[error("network error: {source}")]
    Reqwest { source: reqwest::Error },

    #[error("failed to create reqwest client: {source}")]
    CreateReqwestClient { source: reqwest::Error },

    #[error(
        "refusing insecure server URL {url}: https:// is required \
         (http:// is allowed for loopback hosts only) — the master-password \
         hash and session tokens would otherwise cross the network in cleartext"
    )]
    InsecureServerUrl { url: String },

    #[error("invalid server URL {url}: {source}")]
    InvalidServerUrl {
        url: String,
        source: url::ParseError,
    },

    /// `message` is the server's own explanation (Bitwarden's `message` plus
    /// `validationErrors`, Vaultwarden's `error_description`, or the raw body
    /// when it is not JSON). Without it a validation failure surfaces as a
    /// bare "400" and the user cannot tell what the server rejected.
    #[error("{}", request_failed_display(.status, .message))]
    RequestFailed { status: u16, message: String },

    #[error("request unauthorized")]
    RequestUnauthorized,

    #[error("invalid two factor provider: {ty}")]
    InvalidTwoFactorProvider { ty: String },

    #[error("invalid kdf type: {ty}")]
    InvalidKdfType { ty: String },

    #[error("incorrect password: {message}")]
    IncorrectPassword { message: String },

    #[error("registration required")]
    RegistrationRequired,

    #[error("incorrect api key")]
    IncorrectApiKey,

    #[cfg(feature = "debug-api")]
    #[error("json error at {}: {}", .source.path(), .source.inner())]
    Json {
        source: serde_path_to_error::Error<serde_json::Error>,
    },

    #[cfg(not(feature = "debug-api"))]
    #[error("json error: {source}")]
    Json { source: serde_json::Error },

    #[error("two factor authentication required")]
    TwoFactorRequired {
        providers: Vec<u32>, // Using u32 to avoid circular dependency if needed, or just import it
        token: String,
    },

    #[error("new device verification required")]
    NewDeviceVerificationRequired,

    #[error("session envelope: {reason}")]
    SessionEnvelope { reason: String },

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    #[error("other error: {0}")]
    Other(String),
}

pub type Result<T> = std::result::Result<T, Error>;

fn request_failed_display(status: &u16, message: &str) -> String {
    if message.is_empty() {
        format!("request failed with status: {status}")
    } else {
        format!("request failed with status: {status} ({message})")
    }
}
