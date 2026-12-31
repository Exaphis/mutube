# μTube

MuTube enhances YouTube on Apple TV with [TizenTube Cobalt](https://github.com/reisxd/TizenTubeCobalt)'s userscript,
which removes ads and adds support for features like SponsorBlock.

## Setup

MuTube has been tested with YouTube 4.54.01 on Apple TV HD and Apple TV 4K (1st and 3rd generations).

### Requirements

1. `uv` (used to run `patcher.py` and resolve script dependencies)
2. Xcode Command Line Tools (`xcrun` + `clang` with the AppleTV SDK)
3. A decrypted YouTube IPA

### Build

```bash
make
```

Output: `mutube.ipa`

Optional printf tracing in stubs:

```bash
make PRINTF_LOGS=1
```

The build removes the IPA's device allowlist to support Apple TV HD. To preserve it:

```bash
make KEEP_SUPPORTED_DEVICES=1
```

Run `make clean` before rebuilding with different options.

## Usage

Sideload the generated `mutube.ipa` onto your Apple TV using a tool like [Sideloadly](https://sideloadly.io/).
Once installed, open the YouTube app and you should see a popup on the top right corner indicating that
TizenTube has loaded successfully.

## Playback limits

On **tvOS 26.2+** with **Apple TV 4K (2nd generation and newer)**, MuTube calls
Apple's public `VTRegisterSupplementalVideoDecoderIfAvailable(kCMVideoCodecType_VP9)`
API before Cobalt initializes its decoder capabilities. This unlocks native
VideoToolbox hardware VP9 decoding (including 4K60 SDR and HDR) without needing
the private App Store entitlement.

On older tvOS versions, or models without VP9 hardware decode silicon (Apple TV HD
and Apple TV 4K 1st generation), VP9 falls back to software decoding. MuTube then
applies these caps automatically:

| Device | Limits |
| --- | --- |
| Apple TV HD | VP9 up to 1080p30 or 720p. Uses H.264 for 1080p60. |
| Apple TV 4K (1st generation) | Allows 1440p60 and 4K30, but blocks 4K60. HDR allows 1080p60, 1440p30 and 4K30. |
| Apple TV 4K (2nd through 4th generations) | No additional caps. |
| Unrecognized models | Same general caps as the 4K (1st generation), unless hardware VP9 is active (then no caps). |

Known issues:

- 4K (1st generation): 4K30 HDR can still hitch. Set `BLOCK_4K_HDR = true` in
  `inject.js` to cap HDR at 1440p; it defaults to `false`.
- 4K (2nd and 3rd generations): audio sync issues are still reported, including
  videos over an hour long on the 3rd generation.

For device-detection debugging, set `SHOW_BANNER = true` in `inject.js` to show
the detected model and active caps for 15 seconds after launch. The banner
appears automatically on unrecognized models.
