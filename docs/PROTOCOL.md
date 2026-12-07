# MOONDROP MM3A HID Protocol Reference

- **Vendor ID:** `0x35D8` (`13784`)
- **Product ID:** `0x012E` (`302`)
- **HID Report ID:** `0x4B` (`75`)
- **PEQ Bands:** `8`
- **Custom PEQ Slot Index:** `63` (`0x3F`)
- **Official Preset Slot Indices:** `0` (Monitor), `1` (Music), `2` (Movie), `3` (Game)

## Packet Framing

| Byte | Field | Description |
|---|---|---|
| `0` | `OP` | `0x01` = Write, `0x80` = Read |
| `1` | `CMD` | Command ID |
| `2` | `LEN` | Payload length in bytes |
| `3..` | `PAYLOAD` | Little-endian command payload |

## Commands

| CMD (dec) | CMD (hex) | Name | Payload |
|---|---|---|---|
| `1` | `0x01` | `EQ_SAVE_FLASH` | None — commits active EQ & bands to flash |
| `4` | `0x04` | `OFFSET_SAVE_FLASH` | None — commits pre-gain / offset to flash |
| `5` | `0x05` | `FLASH_CLEAR` | `u8 target` (`4` = erase all) |
| `9` | `0x09` | `EQ_UPDATE` | Write: `[0x00, bandIdx, 0x00, 0x00, u16 freq, i16 q_q8, i16 gain_q8, u8 filterType]` (11 bytes) |
| `12` | `0x0C` | `FIRMWARE_VERSION` | Read returns ASCII version string |
| `15` | `0x0F` | `EQ_ACTIVE` | `u8 slotIndex` (`0..3` presets, `63` custom PEQ) |
| `35` | `0x23` | `PRE_GAIN` | `i16 gain_q8` (`-128.0` to `0.0` dB) |
| `43` | `0x2B` | `PROMPT_TONE` | `[u8 enabled, u8 volume(0-100), u8 conf]` (FW >= `1.2.6`) |
| `44` | `0x2C` | `SKU_SN` | Read returns `[u8 color, u8 lang, 20-byte SN]` |
| `48` | `0x30` | `LR_CHANNEL_REVERSE` | `u8 enabled` (`0` or `1`) |
| `57` | `0x39` | `AUTO_SLEEP` | `u8 enabled` (`0` or `1`) |

## Fixed-Point Encoding (`Q8.8`)

`gain` and `q` values are signed 16-bit little-endian integers scaled by `256` (`Math.round(value * 256)`).
When writing full custom PEQ curves, pre-gain is temporarily ducked to `-128.0 dB` while bands are written, then restored before committing to flash.
