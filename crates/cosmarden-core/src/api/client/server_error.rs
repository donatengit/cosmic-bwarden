//! Turn an unsuccessful API response body into a message a user can act on.
//!
//! Bitwarden cloud answers validation failures with
//! `{"message": ..., "validationErrors": {"Notes": ["..."]}}`, Vaultwarden with
//! `{"error": ..., "error_description": ...}`, and a proxy in front of either
//! may answer with plain text. `Error::RequestFailed` keeps only the status for
//! matching (the agent refreshes on 401), so this summary is what reaches the
//! CLI and the UI — a bare "400" hides the one line that says which field was
//! rejected and why.

/// Longest summary kept in the error; the journal keeps the raw body.
const SUMMARY_MAX: usize = 300;
/// Bound on the body we are willing to parse, so an HTML error page cannot
/// make us walk megabytes.
const BODY_MAX: usize = 4000;

pub(crate) fn summarize(body: &str) -> String {
    let body = truncate(body.trim(), BODY_MAX);
    if body.is_empty() {
        return String::new();
    }

    if let Ok(serde_json::Value::Object(obj)) = serde_json::from_str::<serde_json::Value>(&body) {
        let mut parts = Vec::new();
        if let Some(msg) = obj
            .get("message")
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            parts.push(msg.to_string());
        }
        if let Some(errors) = obj
            .get("validationErrors")
            .and_then(serde_json::Value::as_object)
        {
            for (field, value) in errors {
                let messages = match value {
                    serde_json::Value::Array(items) => items
                        .iter()
                        .filter_map(serde_json::Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join("; "),
                    serde_json::Value::String(s) => s.trim().to_string(),
                    _ => String::new(),
                };
                if !messages.is_empty() {
                    parts.push(format!("{field}: {messages}"));
                }
            }
        }
        if parts.is_empty() {
            for key in ["error_description", "error"] {
                if let Some(msg) = obj
                    .get(key)
                    .and_then(serde_json::Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    parts.push(msg.to_string());
                }
            }
        }
        if !parts.is_empty() {
            return truncate(&parts.join(" — "), SUMMARY_MAX);
        }
    }

    truncate(&body, SUMMARY_MAX)
}

fn truncate(s: &str, max: usize) -> String {
    let mut out: String = s.chars().take(max).collect();
    if s.chars().count() > max {
        out.push('…');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::summarize;

    #[test]
    fn bitwarden_validation_errors_name_the_field() {
        let body = r#"{"object":"error","message":"The model state is invalid.","validationErrors":{"Notes":["The field Notes exceeds the maximum encrypted value length of 10000 characters."]},"exceptionMessage":null,"exceptionStackTrace":null,"innerExceptionMessage":null}"#;
        let summary = summarize(body);
        assert!(
            summary.contains("Notes"),
            "the rejected field must survive: {summary}"
        );
        assert!(
            summary.contains("10000"),
            "the limit must survive: {summary}"
        );
        assert!(
            summary.contains("model state is invalid"),
            "the server message must survive: {summary}"
        );
    }

    #[test]
    fn vaultwarden_error_description_is_used() {
        let body = r#"{"error":"","error_description":"Invalid user cipher"}"#;
        assert_eq!(summarize(body), "Invalid user cipher");
    }

    #[test]
    fn plain_text_body_is_passed_through() {
        assert_eq!(summarize("Bad Gateway\n"), "Bad Gateway");
    }

    #[test]
    fn empty_body_yields_no_message() {
        assert_eq!(summarize("   "), "");
    }

    #[test]
    fn long_summaries_are_truncated() {
        let summary = summarize(&"x".repeat(1000));
        assert_eq!(summary.chars().count(), 301); // 300 + the ellipsis
        assert!(summary.ends_with('…'));
    }
}
