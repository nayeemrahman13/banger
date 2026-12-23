#!/usr/bin/env python3
"""Validate the assistant-facing Banger Agent Skill package."""

from pathlib import Path
import json
import re
import sys

try:
    import yaml
except ImportError:  # pragma: no cover - depends on the validator environment
    yaml = None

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


if yaml is not None:
    class UniqueKeyLoader(yaml.SafeLoader):
        pass

    def construct_unique_mapping(loader, node, deep=False):
        mapping = {}
        for key_node, value_node in node.value:
            key = loader.construct_object(key_node, deep=True)
            if key in mapping:
                raise ValueError(f"duplicate YAML key: {key}")
            mapping[key] = loader.construct_object(value_node, deep=True)
        return mapping

    UniqueKeyLoader.add_constructor(
        yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG,
        construct_unique_mapping,
    )
else:
    UniqueKeyLoader = None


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
    if "keywords" in manifest:
        keywords = manifest.get("keywords")
        if not isinstance(keywords, list) or not all(isinstance(item, str) for item in keywords):
            fail("plugin.json keywords must be an array of strings")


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
    if yaml is None:
        fail("PyYAML is required to validate SKILL.md frontmatter (python3 -m pip install pyyaml)")
        return
    try:
        fields = yaml.load(frontmatter, Loader=UniqueKeyLoader)
    except (yaml.YAMLError, ValueError) as exc:
        fail(f"SKILL.md frontmatter is invalid YAML: {exc}")
        return
    if not isinstance(fields, dict):
        fail("SKILL.md frontmatter must be a YAML mapping")
        return
    if fields.get("name") != "banger-setup":
        fail("SKILL.md frontmatter name must be banger-setup")
    description = fields.get("description")
    if not isinstance(description, str) or not description.strip() or len(description) > 1024:
        fail("SKILL.md description is missing, not a string, or over 1024 characters")
    compatibility = fields.get("compatibility")
    if compatibility is not None and (not isinstance(compatibility, str) or len(compatibility) > 500):
        fail("SKILL.md compatibility is not a string or is over 500 characters")
    metadata = fields.get("metadata")
    if metadata is not None and (
        not isinstance(metadata, dict)
        or any(not isinstance(key, str) or not isinstance(value, str) for key, value in metadata.items())
    ):
        fail("SKILL.md metadata must be a mapping of string keys to string values")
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
