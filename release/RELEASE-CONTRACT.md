# TEa.G3 platform release contract

## Product identity

The product name is **TEa.G3** on both supported platforms. PS4 and PS5 have separate title identifiers, package outputs, release tags, and update archives.

| Platform | Project-selected Title ID | Release tag namespace | Primary asset |
|---|---|---|---|
| PS4 | `TEAG30001` | `ps4-vX.Y.Z` | `TEa.G3-PS4.pkg` |
| PS5 | `PPSA99473` | `ps5-vX.Y.Z` | `TEa.G3-PS5.exfat` |

The machine-readable source is [platform-identities.json](platform-identities.json).

## Important identifier status

The identifiers are **provisional project choices**, not Sony-issued allocations. Their syntax can be checked in CI, but that does not establish that Sony's package/install/update systems will accept them. The PS4 PKG metadata and PS5 app metadata must be checked against the actual platform toolchains, and each package must pass its platform-specific verification before a public release is enabled.

## Release and website contract

1. Build PS4 and PS5 independently; never reuse one platform's package as the other platform's artifact.
2. Run the shared logic and screen tests before either platform build.
3. Verify package metadata: product name, platform, Title ID, Content ID, version, and expected executable/image files.
4. Keep releases separate with the `ps4-v` and `ps5-v` tag namespaces.
5. Upload only verified platform assets to the corresponding release.
6. The website reads published GitHub Releases and enables a platform download only when its matching release and expected asset exist. Draft releases and missing assets must remain unavailable.
7. A successful CI build is not a substitute for a real-console compatibility test. Website status must distinguish build-verified from device-tested.

## Safety and provenance

Keep upstream copyright notices, GPL obligations, and third-party notices intact. Do not claim official Sony allocation or certification. Do not publish game content or unauthorized content.
