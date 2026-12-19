"""
GX Shield — генератор правил.

Завантажує списки фільтрів (EasyList, RuAdList) і перетворює їх на:
  * extension/rules/<id>.json      — мережеві правила declarativeNetRequest (Manifest V3)
  * extension/filters/cosmetic.json — CSS-селектори для приховування банерів

Запуск:  python tools/build_rules.py            (завантажить свіжі списки)
         python tools/build_rules.py --offline  (використає вже завантажені)
"""

import json
import re
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
LISTS_DIR = ROOT / "build" / "lists"

SOURCES = [
    # (id ruleset-у, назва файлу, URL або None для локального файлу, пріоритет)
    ("custom", ROOT / "filters" / "custom.txt", None, 3),
    ("easylist", LISTS_DIR / "easylist.txt", "https://easylist.to/easylist/easylist.txt", 1),
    ("ruadlist", LISTS_DIR / "ruadlist.txt", "https://easylist-downloads.adblockplus.org/advblock.txt", 1),
]

# Ліміт Chrome: гарантовано 30 000 статичних правил на розширення.
TOTAL_RULE_BUDGET = 29_500

TYPE_MAP = {
    "script": "script",
    "image": "image",
    "stylesheet": "stylesheet",
    "css": "stylesheet",
    "object": "object",
    "object-subrequest": "object",
    "xmlhttprequest": "xmlhttprequest",
    "xhr": "xmlhttprequest",
    "subdocument": "sub_frame",
    "frame": "sub_frame",
    "ping": "ping",
    "beacon": "ping",
    "media": "media",
    "font": "font",
    "websocket": "websocket",
    "other": "other",
}
ALL_TYPES = sorted(set(TYPE_MAP.values()))

# Опції, які DNR не вміє — правило пропускаємо цілком.
UNSUPPORTED = {
    "popup", "csp", "redirect", "redirect-rule", "rewrite", "removeparam",
    "sitekey", "genericblock", "header", "webrtc", "replace", "permissions",
    "urltransform", "cookie", "badfilter", "empty", "mp4", "inline-script",
    "inline-font", "popunder", "to", "from", "method", "denyallow", "strict1p",
    "strict3p", "ehide", "shide", "specifichide", "elemhide", "generichide",
}

EXTENDED_CSS = re.compile(
    r":-abp-|:has-text|:contains|:xpath|:upward|:remove|:style|:matches-css|"
    r":min-text-length|:watch-attr|:others|:nth-ancestor|:matches-path|"
    r":matches-attr|:matches-prop|:if\(|:if-not|:-ext-|\[-ext-|:matches-media|"
    r":remove-attr|:remove-class"
)

OPTIONS_RE = re.compile(r"^[a-z0-9_~,=|.*\-]+$", re.I)


def download(path: Path, url: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    print(f"  завантаження {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "GX-Shield-builder/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        path.write_bytes(resp.read())


def to_ascii_domain(d: str):
    d = d.strip().lower().rstrip(".")
    if not d or "*" in d or "/" in d or ":" in d:
        return None
    try:
        d = d.encode("idna").decode("ascii")
    except Exception:
        return None
    if not re.fullmatch(r"[a-z0-9.-]+", d) or "." not in d and d != "localhost":
        return None
    return d


def parse_domain_list(value: str, sep: str):
    inc, exc, bad = [], [], False
    for part in value.split(sep):
        part = part.strip()
        if not part:
            continue
        neg = part.startswith("~")
        d = to_ascii_domain(part[1:] if neg else part)
        if d is None:
            if not neg:
                bad = True
            continue
        (exc if neg else inc).append(d)
    return inc, exc, bad


class Converter:
    def __init__(self, priority: int):
        self.base_priority = priority
        self.rules = []
        # Групування простих доменних фільтрів у одне правило з requestDomains
        self.domain_groups = defaultdict(list)
        self.skipped = 0
        # косметика
        self.generic = []
        self.generic_exceptions = set()
        self.specific = defaultdict(list)
        self.exceptions = defaultdict(list)
        self.nohide = set()  # $elemhide — без косметики
        self.generichide = set()  # $generichide — без загальних селекторів

    # ---------------- мережеві фільтри ----------------
    def network(self, line: str):
        allow = line.startswith("@@")
        if allow:
            line = line[2:]
        pattern, opts = line, ""
        idx = line.rfind("$")
        if idx >= 0:
            if not OPTIONS_RE.match(line[idx + 1:]):
                self.skipped += 1  # напр. $csp=... з пробілами — не підтримується
                return
            pattern, opts = line[:idx], line[idx + 1:]
        inner = pattern[2:] if pattern.startswith("||") else pattern[1:] if pattern.startswith("|") else pattern
        if "|" in inner.rstrip("|") or any(ch.isspace() for ch in pattern):
            self.skipped += 1  # DNR дозволяє «|» лише на початку/в кінці
            return

        if pattern.startswith("/") and pattern.endswith("/") and len(pattern) > 2:
            self.skipped += 1  # регулярні вирази DNR обмежує 1000 шт. — пропускаємо
            return

        types, excl_types = set(), set()
        domain_type = None
        init_inc, init_exc = [], []
        case = False
        important = False
        document = False
        for opt in filter(None, (o.strip().lower() for o in opts.split(","))):
            neg = opt.startswith("~")
            name = opt[1:] if neg else opt
            value = None
            if "=" in name:
                name, value = name.split("=", 1)
            if name in ("third-party", "3p"):
                domain_type = "firstParty" if neg else "thirdParty"
            elif name in ("first-party", "1p"):
                domain_type = "thirdParty" if neg else "firstParty"
            elif name == "domain" and value:
                init_inc, init_exc, bad = parse_domain_list(value, "|")
                if bad and not init_inc:
                    self.skipped += 1
                    return
            elif name == "match-case":
                case = True
            elif name == "important":
                important = True
            elif name in ("document", "doc"):
                document = True
            elif name in ("elemhide", "ehide", "generichide", "ghide") and allow:
                host = self._host_of(pattern)
                if host:
                    (self.nohide if name in ("elemhide", "ehide") else self.generichide).add(host)
                return
            elif name == "all":
                types.update(ALL_TYPES)
                types.add("main_frame")
            elif name in TYPE_MAP:
                (excl_types if neg else types).add(TYPE_MAP[name])
            elif name in UNSUPPORTED or name.startswith("rewrite"):
                self.skipped += 1
                return
            else:
                self.skipped += 1
                return

        if document and not allow:
            self.skipped += 1
            return

        pattern = pattern.strip()
        if pattern in ("", "*", "|", "||"):
            if not init_inc:
                self.skipped += 1
                return
            pattern = ""
        if pattern.startswith("||*"):
            pattern = pattern[3:].lstrip("*") or ""
        try:
            pattern.encode("ascii")
        except UnicodeEncodeError:
            self.skipped += 1
            return
        if pattern and len(pattern.strip("|*^")) < 3:
            self.skipped += 1
            return

        priority = self.base_priority + (1 if important else 0)
        condition = {}
        if domain_type:
            condition["domainType"] = domain_type
        if init_inc:
            condition["initiatorDomains"] = sorted(set(init_inc))
        if init_exc:
            condition["excludedInitiatorDomains"] = sorted(set(init_exc))

        if allow and document:
            action = {"type": "allowAllRequests"}
            condition["resourceTypes"] = ["main_frame", "sub_frame"]
            priority += 1
        else:
            action = {"type": "allow" if allow else "block"}
            if types:
                condition["resourceTypes"] = sorted(types - excl_types)
                if not condition["resourceTypes"]:
                    self.skipped += 1
                    return
            elif excl_types:
                condition["excludedResourceTypes"] = sorted(excl_types)

        m = re.fullmatch(r"\|\|([a-z0-9.\-]+)\^\|?", pattern, re.I)
        if m and not case and action["type"] != "allowAllRequests":
            d = to_ascii_domain(m.group(1))
            if d:
                key = (json.dumps(action, sort_keys=True), json.dumps(condition, sort_keys=True), priority)
                self.domain_groups[key].append(d)
                return

        if pattern:
            condition["urlFilter"] = pattern
        if case:
            condition["isUrlFilterCaseSensitive"] = True
        self.rules.append({"priority": priority, "action": action, "condition": condition})

    @staticmethod
    def _host_of(pattern: str):
        m = re.match(r"\|\|([a-z0-9.\-]+)", pattern, re.I)
        return to_ascii_domain(m.group(1)) if m else None

    # ---------------- косметичні фільтри ----------------
    def cosmetic(self, line: str, sep: str):
        domains, selector = line.split(sep, 1)
        selector = selector.strip()
        if not selector or selector.startswith("+js") or selector.startswith("^"):
            return
        if EXTENDED_CSS.search(selector) or "{" in selector or "}" in selector:
            self.skipped += 1
            return
        inc, exc, bad = parse_domain_list(domains, ",") if domains else ([], [], False)
        if bad and not inc:
            return
        is_exception = sep == "#@#"
        if is_exception:
            if not inc:
                self.generic_exceptions.add(selector)
            for d in inc:
                self.exceptions[d].append(selector)
            return
        if inc:
            for d in inc:
                self.specific[d].append(selector)
            for d in exc:
                self.exceptions[d].append(selector)
        else:
            self.generic.append(selector)
            for d in exc:
                self.exceptions[d].append(selector)

    def feed(self, text: str):
        for raw in text.splitlines():
            line = raw.strip()
            if not line or line.startswith("!") or line.startswith("["):
                continue
            if "#@#" in line:
                self.cosmetic(line, "#@#")
            elif "##" in line:
                self.cosmetic(line, "##")
            elif re.search(r"#[?$%@]+#", line):
                continue  # розширений синтаксис (scriptlets, ext-css) — не підтримується
            else:
                self.network(line)

    def build_rules(self, start_id: int = 1):
        out = []
        for (action, condition, priority), domains in self.domain_groups.items():
            cond = json.loads(condition)
            uniq = sorted(set(domains))
            # великі групи ріжемо, щоб правила лишались компактними
            for i in range(0, len(uniq), 2000):
                c = dict(cond)
                c["requestDomains"] = uniq[i:i + 2000]
                out.append({"priority": priority, "action": json.loads(action), "condition": c})
        # дедуплікація
        seen = set()
        for r in self.rules:
            k = json.dumps(r, sort_keys=True)
            if k not in seen:
                seen.add(k)
                out.append(r)
        for i, r in enumerate(out, start_id):
            r["id"] = i
        return out


def redirect_rules(start_id: int):
    """Підміна рекламних SDK на «порожні» заглушки: плеєр думає, що реклами немає, і одразу грає відео."""
    redirects = [
        ("||imasdk.googleapis.com/js/sdkloader/ima3.js", "/resources/ima3.js"),
        ("||imasdk.googleapis.com/js/sdkloader/ima3_debug.js", "/resources/ima3.js"),
    ]
    return [
        {
            "id": start_id + i,
            "priority": 10,
            "action": {"type": "redirect", "redirect": {"extensionPath": path}},
            "condition": {"urlFilter": url, "resourceTypes": ["script"]},
        }
        for i, (url, path) in enumerate(redirects)
    ]


def main():
    offline = "--offline" in sys.argv
    (EXT / "rules").mkdir(parents=True, exist_ok=True)
    (EXT / "filters").mkdir(parents=True, exist_ok=True)

    generic, generic_exc = [], set()
    specific, exceptions = defaultdict(list), defaultdict(list)
    nohide, generichide = set(), set()
    budget = TOTAL_RULE_BUDGET

    for rid, path, url, priority in SOURCES:
        if url and (not offline or not path.exists()):
            try:
                download(path, url)
            except Exception as e:
                print(f"  ! не вдалося завантажити {url}: {e}")
                if not path.exists():
                    (EXT / "rules" / f"{rid}.json").write_text("[]", encoding="utf-8")
                    continue
        conv = Converter(priority)
        conv.feed(path.read_text(encoding="utf-8-sig", errors="replace"))
        rules = conv.build_rules()
        if rid == "custom":
            rules += redirect_rules(len(rules) + 1)
        if len(rules) > budget:
            # пріоритет: allow-правила та короткі доменні блоки, решту обрізаємо
            rules.sort(key=lambda r: (r["action"]["type"] == "block", "urlFilter" in r["condition"]))
            rules = rules[:budget]
            for i, r in enumerate(rules, 1):
                r["id"] = i
            print(f"  ! {rid}: правила обрізано до {budget}")
        budget -= len(rules)
        (EXT / "rules" / f"{rid}.json").write_text(
            json.dumps(rules, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"[{rid}] мережевих правил: {len(rules)}, загальних селекторів: {len(conv.generic)}, "
              f"сайтів зі своїми селекторами: {len(conv.specific)}, пропущено: {conv.skipped}")

        generic += conv.generic
        generic_exc |= conv.generic_exceptions
        for d, s in conv.specific.items():
            specific[d] += s
        for d, s in conv.exceptions.items():
            exceptions[d] += s
        nohide |= conv.nohide
        generichide |= conv.generichide

    generic = sorted(set(generic) - generic_exc)
    cosmetic = {
        "generic": generic,
        "specific": {d: sorted(set(s)) for d, s in sorted(specific.items())},
        "exceptions": {d: sorted(set(s)) for d, s in sorted(exceptions.items())},
        "nohide": sorted(nohide),
        "generichide": sorted(generichide),
    }
    (EXT / "filters" / "cosmetic.json").write_text(
        json.dumps(cosmetic, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Косметика: {len(generic)} загальних селекторів, {len(specific)} сайтів. "
          f"Залишок бюджету правил: {budget}")


if __name__ == "__main__":
    main()
