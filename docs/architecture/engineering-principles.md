# Engineering principles

These are constraints for future implementation, not evidence that product capabilities exist.

1. **Modular architecture:** keep components cohesive and boundaries explicit.
2. **SOLID:** favor focused responsibilities, stable abstractions, and small interfaces.
3. **Separation of concerns:** distinguish domain decisions, application composition, transport, persistence, and provider integrations.
4. **Dependency inversion:** depend on domain-owned ports and contracts, not concrete infrastructure.
5. **Provider-agnostic AI:** product behavior must not require one model vendor.
6. **Plugin-based extensibility:** expose narrow, versioned extension points; keep optional plugins out of the core.
7. **Type safety:** retain strict TypeScript and validate untrusted runtime data at boundaries.
8. **Testability:** make side effects explicit and test behavior without live providers or services.
9. **Security by default:** minimize data collection and permissions; protect secrets; treat analyzed code and plugin input as untrusted.
10. **Local-first execution:** keep core workflows locally usable; make cloud execution explicit and optional.

## Boundary-specific guidance

- **Errors:** add actionable context at the boundary that can recover or report the failure. Preserve causes; do not silently substitute success-shaped values.
- **Observability:** applications own sinks and lifecycle. Domain packages should depend only on a narrow interface if logging or tracing is genuinely required.
- **Security:** applications enforce authentication and transport policy; packages validate their own external inputs and avoid leaking repository contents through logs or remote providers.
- **Compatibility:** version public contracts deliberately. Keep implementation details out of exports.
- **Architecture fitness:** automate dependency-direction checks when real package source imports exist; documentation alone is not enforcement.

See [package dependencies](package-dependencies.md) and [package conventions](../engineering/package-conventions.md).
