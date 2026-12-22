"""OCR locale di JazzGrant: RapidOCR su PDF scansionati, in memoria, offline.
Una riga JSON per documento su stdin: {"id", "file" | "b64", "pagine"}.
Una riga JSON per risposta su stdout: {"id", "testo", "lette", "totali", "secondi", "errore"}.
Il modello si carica una volta sola (circa 40 s) e resta in memoria finché stdin è aperto."""
import sys, json, base64, time
import pymupdf
from rapidocr_onnxruntime import RapidOCR

sys.stdin.reconfigure(encoding="utf-8")  # percorsi con lettere accentate o polacche
sys.stdout.reconfigure(encoding="utf-8")
ocr = RapidOCR()
print(json.dumps({"pronto": True}), flush=True)
for riga in sys.stdin:
    if not riga.strip():
        continue
    j = json.loads(riga)
    inizio = time.time()
    out = {"id": j["id"], "testo": "", "lette": 0, "totali": 0}
    try:
        doc = pymupdf.open(j["file"]) if j.get("file") else pymupdf.open(stream=base64.b64decode(j["b64"]), filetype="pdf")
        out["totali"] = doc.page_count
        pagine = []
        for p in doc.pages(0, min(int(j.get("pagine", 15)), doc.page_count)):
            z = min(150 / 72, 4000 / max(p.rect.width, p.rect.height, 1))  # al massimo 4000 px sul lato lungo
            res, _ = ocr(p.get_pixmap(matrix=pymupdf.Matrix(z, z)).tobytes("png"))
            pagine.append("\n".join(r[1] for r in (res or [])))
            out["lette"] += 1
        out["testo"] = "\n\n".join(pagine)
    except Exception as e:
        out["errore"] = str(e)[:300]
    out["secondi"] = round(time.time() - inizio, 1)
    print(json.dumps(out), flush=True)
