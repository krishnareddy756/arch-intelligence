# Plugin SDK and extension architecture

**Status:** Foundational SDK contracts are implemented. The host runtime, discovery, sandbox, and execution are not implemented.

## Package boundary

`@arch-intelligence/plugin-sdk` depends on the public APIs of `@arch-intelligence/contracts` and `@arch-intelligence/core`. It reuses the shared `PluginMetadataSchema` and domain types, then adds category, extension-point, permission-request, trust, and lifecycle contracts.

The SDK provides an in-memory registry of validated metadata. Registration does not import a plugin module, resolve an entry point, invoke lifecycle hooks, or execute third-party code. `ArchIntelligencePlugin` and its handlers are author-facing TypeScript interfaces only; no runner is included.

## Supported categories and extension points

Each category maps to a versioned extension point and a required capability:

| Category                | Extension point           | Capability               | Baseline permission                                         |
| ----------------------- | ------------------------- | ------------------------ | ----------------------------------------------------------- |
| Language analyzer       | `language-analyzer`       | `source.analysis`        | `repository.read`                                           |
| Architecture discovery  | `architecture-discovery`  | `architecture.discovery` | None                                                        |
| Diagram generator       | `diagram-generator`       | `diagram.generate`       | None                                                        |
| Documentation generator | `documentation-generator` | `documentation.generate` | None                                                        |
| Security analyzer       | `security-analyzer`       | `security.analysis`      | `repository.read`                                           |
| Dependency analyzer     | `dependency-analyzer`     | `dependency.analysis`    | `repository.read`                                           |
| AI provider             | `ai-provider`             | `ai.provider`            | None; network access must be separately requested if needed |
| Coding-agent adapter    | `coding-agent-adapter`    | `agent.adapter`          | None                                                        |

These are type-level extension contracts, not implementations of analyzers, AI providers, or agent integrations. Domain-oriented handlers use shared repository and architecture types. AI-provider and coding-agent adapter payloads remain generic JSON until their owning stages define stable contracts.

## Manifest and configuration

`PluginManifestSchema` extends the existing shared metadata with:

- One or more unique categories and matching extension-point declarations.
- The capability required by each category.
- A SemVer range for the SDK API and for each extension point.
- Permission requests with a required/optional flag and a human-readable reason.
- A declarative configuration definition.

The permission request list must exactly match `metadata.requestedPermissions`. Categories that receive source text (`language-analyzer`, `security-analyzer`, and `dependency-analyzer`) must explicitly mark `repository.read` as required. Other categories receive host-supplied graph or JSON data and do not receive that permission by default. An AI provider that needs outbound access must separately request `network.request`. A manifest cannot assign itself a trust level. The host assigns `untrusted`, `community`, `verified`, or `built-in` during registration.

Configuration definitions support string, number, boolean, and enum values, including required flags, defaults, length/range constraints, and a `secret` marker. `validatePluginConfiguration` rejects unknown keys, missing required values, invalid types, and values outside the declared constraints. It only validates values; secret storage and redaction remain host responsibilities.

Example manifest:

```json
{
  "manifestVersion": 1,
  "pluginId": "@acme/typescript-inspector",
  "displayName": "TypeScript inspector",
  "version": "1.2.0",
  "compatibleApiRange": "^1.0.0",
  "description": "Adds TypeScript symbols to repository analysis.",
  "capabilities": ["source.analysis"],
  "requestedPermissions": ["repository.read"],
  "extensions": {},
  "categories": ["language-analyzer"],
  "extensionPoints": [{ "id": "language-analyzer", "apiVersionRange": "^1.0.0" }],
  "permissionRequests": [
    {
      "permission": "repository.read",
      "required": true,
      "reason": "Read only the repository files selected for analysis."
    }
  ],
  "configuration": {
    "properties": {
      "maxFileBytes": {
        "type": "number",
        "minimum": 1,
        "maximum": 10000000,
        "defaultValue": 1000000
      },
      "includeGenerated": {
        "type": "boolean",
        "defaultValue": false
      }
    }
  }
}
```

## Registration and compatibility

`PluginRegistry.register` accepts untrusted manifest data and validates it before storing a defensive copy. It rejects duplicate plugin IDs, incompatible API/extension-point ranges, malformed grants, grants not requested by the plugin, and missing grants for required permissions. Optional permissions can remain ungranted.

Version compatibility uses SemVer ranges, not string equality. The host supplies its SDK version and the versions of supported extension points. `checkPluginCompatibility` returns incompatibility details; registry registration requires a compatible result.

`authorizePluginCapability` is a host-side policy helper. It confirms the capability is declared and that both the extension point's baseline permissions and the requested operation's additional permissions were requested and granted. It returns an authorization result; it does not dispatch a handler or confer operating-system access.

## Lifecycle contracts

The lifecycle states are `discovered`, `validated`, `awaiting-approval`, `approved`, `starting`, `active`, `stopping`, `stopped`, `failed`, and `disabled`. `transitionPluginLifecycle` validates allowed transitions and requires a reason for failure or disablement. Registration produces a `validated` record. The helper does not persist lifecycle events or start/stop plugins.

## Security model and isolation boundary

Permission declarations, grants, capabilities, and trust labels are policy inputs, not sandboxing mechanisms. In particular:

- A plugin cannot self-assign a trust level or grant.
- The registry stores metadata only; it does not load packages or execute callbacks.
- Permission grants must be explicitly supplied by the host. Missing required grants prevent registration; missing optional grants prevent authorization for operations that require them.
- Trust level does not implicitly grant permissions or bypass capability checks.
- `process.spawn`, filesystem, network, and repository access remain coarse declarations from the shared contract. A future host must broker narrowly scoped operations rather than expose ambient access.

### Future execution strategy

Before any plugin execution is enabled, define and review a threat model and platform-specific sandbox ADR. The intended direction is a separate, least-privilege worker process with versioned, bounded request/response messages over an authenticated local IPC channel. The host should pass only selected read-only repository snapshots, avoid inheriting credentials/environment variables, deny network and process creation by default, enforce CPU/memory/time/output limits, and terminate workers on policy violations.

A child process alone is not a security sandbox. The worker must also run under operating-system isolation appropriate to the platform, with explicit filesystem and network restrictions. On Windows this requires a reviewed restricted-token/AppContainer-style approach; Linux/macOS require their own tested isolation mechanisms. If a reliable sandbox cannot be established, third-party execution must remain disabled.

## Third-party developer workflow

1. Select the narrowest supported category and implement its typed handler contract.
2. Define a manifest with matching capability and extension point, API ranges, configuration, and justified permission requests.
3. Validate the manifest and configuration with the SDK schemas and test both allowed and denied permission cases.
4. Publish source and documentation through the repository's normal review process; there is no marketplace or dynamic package discovery.
5. A future host may register the metadata, obtain user approval, and execute only after its sandbox and broker policies are available.

No marketplace, loader, plugin runtime, AI integration, MCP integration, or frontend is included in this stage.
