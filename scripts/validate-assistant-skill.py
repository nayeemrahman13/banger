#!/usr/bin/env python3
"""Validate the assistant-facing Banger Agent Skill package."""

from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugin.json"
SKILL_DIR = ROOT / "skills" / "banger-setup"
SKILL = SKILL_DIR / "SKILL.md"
REFERENCES = [
    "platform-capabilities.md",
    "matching-rules.md",
    "muse.md",
    "grokbot.md",
]
ALLOWED_MANIFEST_FIELDS = {
    "$schema",
    "name",
    "version",
    "displayName",
    "description",
    "author",
    "homepage",
    "repository",
    "license",
    "privacyPolicyUrl",
    "termsOfServiceUrl",
    "keywords",
    "extensions",
}
NAME_RE = re.compile(r"^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$")

errors = []


def fail(message):
    errors.append(message)


def validate_manifest():
    if not PLUGIN.exists():
        fail("plugin.json is missing")
        return
    try:
        manifest = json.loads(PLUGIN.read_text())
    except json.JSONDecodeError as exc:
        fail(f"plugin.json is invalid JSON: {exc}")
        return
    if manifest.get("$schema") != "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json":
        fail("plugin.json has the wrong $schema")
    name = manifest.get("name")
    if not isinstance(name, str) or not NAME_RE.fullmatch(name) or "--" in name or ".." in name:
        fail("plugin.json name is missing or invalid")
    unknown = sorted(set(manifest) - ALLOWED_MANIFEST_FIELDS)
    if unknown:
        fail(f"plugin.json has unknown top-level fields: {', '.join(unknown)}")
    if "author" in manifest and not isinstance(manifest["author"], dict):
        fail("plugin.json author must be an object")
    if "keywords" in manifest and not all(isinstance(item, str) for item in manifest.get("keywords", [])):
        fail("plugin.json keywords must be strings")


def validate_skill():
    if not SKILL.exists():
        fail("skills/banger-setup/SKILL.md is missing")
        return
    text = SKILL.read_text()
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        fail("SKILL.md must start with YAML frontmatter")
        return
    try:
        end = lines[1:].index("---") + 1
    except ValueError:
        fail("SKILL.md frontmatter is not closed")
        return
    frontmatter = "\n".join(lines[1:end])
    fields = {}
    for line in frontmatter.splitlines():
        match = re.match(r"^([a-z][a-z0-9-]*):\s*(.*)$", line)
        if match:
            fields[match.group(1)] = match.group(2).strip().strip('"')
    if fields.get("name") != "banger-setup":
        fail("SKILL.md frontmatter name must be banger-setup")
    description = fields.get("description", "")
    if not description or len(description) > 1024:
        fail("SKILL.md description is missing or over 1024 characters")
    compatibility = fields.get("compatibility", "")
    if len(compatibility) > 500:
        fail("SKILL.md compatibility is over 500 characters")
    body = "\n".join(lines[end + 1:])
    for reference in REFERENCES:
        if f"references/{reference}" not in body:
            fail(f"SKILL.md does not point agents to references/{reference}")
    for required in ["Muse", "Grok Bot", "Spotify", "Capture mode", "Setup mode"]:
        if required not in body:
            fail(f"SKILL.md is missing expected operating instruction: {required}")


def validate_references():
    for reference in REFERENCES:
        path = SKILL_DIR / "references" / reference
        if not path.exists():
            fail(f"missing reference file {reference}")
        elif not path.read_text().strip():
            fail(f"reference file {reference} is empty")


def validate_prompts():
    expected = "https://github.com/nayeemrahman13/banger/tree/main/skills/banger-setup"
    for name in ["muse.txt", "grokbot.txt"]:
        path = ROOT / "prompts" / name
        if not path.exists():
            fail(f"prompts/{name} is missing")
            continue
        text = path.read_text()
        if expected not in text:
            fail(f"prompts/{name} does not point at the canonical skill package")
        if "Do not use Nayeem's Banger Spotify app" not in text:
            fail(f"prompts/{name} is missing the Spotify authorization boundary")


validate_manifest()
validate_skill()
validate_references()
validate_prompts()

if errors:
    for error in errors:
        print(f"error: {error}", file=sys.stderr)
    sys.exit(1)

print("assistant skill package valid")
