"""Only operator-selected, tracked text files can enter model context."""

import ast
import difflib
import subprocess
from pathlib import Path


def inspect_repo(repo, files):
    root = Path(repo).resolve(strict=True)
    if len(files) > 5:
        raise ValueError("Select at most five files")
    result = {}
    for name in files:
        p = root / name
        if (
            p.resolve(strict=True) != p
            or not p.is_relative_to(root)
            or p.suffix
            not in {".py", ".ts", ".js", ".go", ".yaml", ".yml", ".toml", ".json"}
            or p.stat().st_size > 12000
            or not p.is_file()
            or any(x.startswith(".") for x in Path(name).parts)
        ):
            raise ValueError(
                "Choose small tracked source or config files inside the repository"
            )
        subprocess.run(
            [
                "git",
                "-C",
                str(root),
                "--literal-pathspecs",
                "ls-files",
                "--error-unmatch",
                "--",
                name,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        text = p.read_text()
        functions = {}
        if p.suffix == ".py":
            functions = {
                n.name: n.lineno
                for n in ast.walk(ast.parse(text))
                if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
            }
        result[name] = dict(text=text, functions=functions)
    return result


def patch(files, change):
    if not change or change.get("path") not in files:
        return ""
    name = change["path"]
    original = files[name]["text"]
    old, new = change["before"], change["after"]
    if not old.strip() or original.count(old) != 1 or old == new:
        return ""
    edited = original.replace(old, new, 1)
    if name.endswith(".py"):
        try:
            ast.parse(edited)
        except SyntaxError:
            return ""
    return "".join(
        difflib.unified_diff(
            original.splitlines(True), edited.splitlines(True), "a/" + name, "b/" + name
        )
    )
