# Python Standards

Companions: [Design standards](../default/standards.md) · [Google ADK and GCP field guide](google-adk.md).

## Python services and integrations

- Check the target interpreter and installed package versions before changing an API call. Use `python -m pip` and `python -m pytest` in the same environment as the application. Record the versions used for a working deployment.
- Use `snake_case` for functions and variables. Give public functions typed arguments and concise docstrings covering inputs, units, return shape and failure behavior. For model-facing functions, names, types and descriptions also determine how the model calls them.
- Keep service configuration and client creation at the application boundary. Resolve packaged files relative to `Path(__file__).resolve().parent`. Pass the path to the runtime `.env` explicitly when the working directory can change.
- Read credentials from the deployment environment. Commit a placeholder-only `.env.example`. Keep `.env`, backups, tokens, cloud keys and unredacted logs out of source control and release archives.
- Give each network client an owner. Use a context manager for scripts; for long-lived services, close the client during shutdown and on partial initialization failures. Keep clients alive while exported callbacks depend on them.
- Normalize external responses once. Distinguish an empty result, missing configuration, unavailable service and invalid payload. Expose a safe customer message and retain redacted diagnostic details for operators.
- Keep money as `Decimal` or exact decimal strings through storage and transport. Apply display formatting at the boundary. Verify unexpected rounding against the stored value.
- Inject clients at external boundaries when needed for deterministic tests. Exercise returned values and failure behavior with fakes, then run a small live check against each real service. Record which checks reached the network.

For agents that combine structured data, documents and web results, use the [routing, evaluation and troubleshooting guide](google-adk.md).
