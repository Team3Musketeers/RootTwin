// The QR codes of a few addresses as rows of 0 and 1, for scripts/qr_check.py (runs on GitHub, see tests.yml).
import { qr } from "../src/ops/ui/qr";
const texts = ["http://10.0.0.7:8000/?ops&room=KRZT", "https://team3musketeers.github.io/RootTwin/?ops", ...[5, 14, 60, 100, 120, 150, 180, 213].map((n) => "https://".padEnd(n, "abc-DEF/09?&=").slice(0, n))];
console.log(JSON.stringify(texts.map((text) => ({ text, rows: qr(text).map((r) => r.map(Number)) }))));
