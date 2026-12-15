[package]
name = "oh_story_dsh"
edition = "v0.13.3"
version = "0.1.0"

[dependencies]
ael = { path = ".gen/ael" }
packs = { path = ".gen/packs" }

[ael]
ignore = ["eslint.config.js", "packages/dsh-plugin/src/client/raw.d.ts", ".agents/**", ".claude/**", ".opencode/**"]
