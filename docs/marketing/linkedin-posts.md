# LinkedIn posts

## Post 1. The perfect holdout trap (AI engineering and FDE leaders)

A rule that passes 59/59 training rows and 31/31 blind holdout rows can still break in production.

While building DiffToRule, I tested a recurring failure mode in enterprise spreadsheet automation using 365 daily operational rows from BPI Challenge 2019 paired with a simple illustrative threshold (`po_lines_created >= 10`).

On Jan to Feb (`59` rows), DiffToRule scanned `678` predicates and found `3` different rules with `0` training errors:
- `po_lines_created >= 10`
- `po_lines_created >= 11`
- `goods_received >= 1`

Standard validation checks a blind March holdout (`31` rows). `goods_received >= 1` passed March `31/31` with zero mistakes.

Then I ran it on Apr to Dec (`275` rows). It produced `14` critical errors.

Even more fragile, flipping a single label on `2018-01-02` caused `9` wrong rules to fit `59/59` and pushed the real policy out of the zero-error set.

Training accuracy and blind holdouts cannot detect when two different business rules agree on recent weeks by coincidence. DiffToRule resolves this before deployment by computing a partition score `Q(x)` across surviving equivalence groups and asking one minimal counterfactual question (`po_lines_created=10, goods_received=0`). Answering that single edge case drops Apr to Dec errors from `14` to `0` using pure deterministic code and `0` LLM tokens.

Repository and measured test suite (`43/43` core checks passing) at https://github.com/codercor/difftorule.

#DataEngineering #AIEngineering #SupplyChain #DeterministicAI #OpenSource

---

## Post 2. Why shadow Excel is the real AI transformation bottleneck (3-lane architecture)

Most enterprise AI transformation projects fail before a model ever sees a prompt, inside shadow Excel sheets.

In supply chain and finance close workflows, analysts download ERP tables, normalize codes, calculate delays, read supplier emails for split shipments, and upload edits back. Trying to replace that whole workflow with a single LLM prompt introduces three silent risks:

- Numeric coercion drops leading zeros on PO IDs.
- One-off dated exceptions leak into next month.
- Hallucinated quantities pass unchecked.

DiffToRule splits before-and-after spreadsheet automation into three explicit lanes behind an independent `ALLOW`, `REVIEW`, or `BLOCK` permission gate:

1. **Lane 1 (Deterministic code, `0` tokens).** Pure typed IR rules learned from historical diffs, with restricted multi-stage SQL export verified row-for-row against `node:sqlite`.
2. **Lane 2 (Evidence-grounded AI).** Reads supplier emails or controller notes only when unstructured text is needed, and enforces deterministic code checks requiring a verbatim substring quote and exact quantity conservation (`120 + 80 = 200` passes, `180 + 90 = 270 != 300` escalates).
3. **Lane 3 (Human governance).** Automatically quarantines duplicate keys (`BLOCK`), conflicting evidence notes (`REVIEW`), and unresolved upstream dependencies. AI proposals never self-promote to `ALLOW` without human policy sign-off.

Built in TypeScript as a local-first workbench and CLI. Happy to compare notes with teams replacing manual ERP-to-Excel workflows.

Read the source and tests at https://github.com/codercor/difftorule.

#AITransformation #ForwardDeployedEngineering #DataGovernance #SAP #EnterpriseAI

---

## Post 3. Turkish summary post for TR tech network

Kurumsal ekiplerde ERP'den Excel'e cekilen, elle duzenlenip geri yuklenen tablolar yapay zeka otomasyonunun en kirilgan noktasidir.

Bu problemi incelemek icin acik kaynakli **DiffToRule** projesini gelistirdim. DiffToRule, gecmis "ham ve son" tablo farklarindan tekrar eden is kurallarini cikarir, belirsiz esik degerlerini tek bir hedefli soruyla ayirir ve sonraki donem calistirmalarini uc kontrollu hatta ayirir:

- **Lane 1 (Deterministik kod, 0 token).** Metin duzenleme, tarih farklari ve esik kurallari saf TypeScript IR ve kisitli SQL olarak calisir.
- **Lane 2 (Kanita dayali yapay zeka).** Yalnizca tedarikci e-postalari veya kontrolor notlari gerektiginde calisir; metinden birebir alinti ve toplam miktar dogrulamasi zorunludur.
- **Lane 3 (Insan onayi).** Cift kayitlar (`BLOCK`), celiskili notlar ve eksik bilgiler otomatik olarak insan incelemesine (`REVIEW`) yonlendirilir.

BPI Challenge 2019 veri setindeki (`365` gunluk kayit) olculen testte, egitim ve Mart kor testini `31/31` hatasiz gecen yanlis bir kural Nisan-Aralik arasinda `14` hata uretti. DiffToRule'un karsi-olgu (`Q(x)`) sorusu bu belirsizligi uretim oncesinde yakalayip hatayi `0`'a indirdi.

`difftorule-core` cekirdek paketinde `43/43` birim ve entegrasyon testi cevirimdisi olarak gecmektedir. Incelemek ve geri bildirim paylasmak isteyenler icin depo baglantisi burada: https://github.com/codercor/difftorule.

#VeriMuhendisligi #YapayZeka #AcikKaynak #SupplyChain #TypeScript
