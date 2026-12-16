# LinkedIn drafts

## A question before writing the SQL

I gave two rules the same 31 days of purchase order data. Both got every day right. Over the next nine months, one made 14 mistakes.

For this example I added a high-volume flag to daily counts from BPI Challenge 2019. At first, checking whether goods had arrived worked just as well as counting new order lines.

One question separates the rules. If we create ten lines and receive no goods, should we flag the day?

That question is why I built DiffToRule. It compares original and edited spreadsheets, shows which rules fit and lets an analyst inspect the cases that would change the result.

Try the calendar or bring a pair of CSV files. https://codercor.github.io/difftorule/

## A model returned a valid quote and missed the shortfall

A purchase order in my test case called for 300 units. The delivery split accounted for 270. The model quoted the note correctly and returned an empty list of quantities.

My verifier checked the sum only when the list contained a number. The empty list left the spreadsheet rule active, so the order passed.

I published the prompts, responses and decision traces for this local Qwen run. The example uses synthetic orders. It shows exactly what a quote check can miss, and why I still recommend reviewing the underlying notes.

https://github.com/codercor/difftorule/blob/main/docs/benchmark-report.md

## Türkçe

Bir Excel dosyasındaki değişiklikleri SQL'e taşırken aynı sonucu veren iki kuraldan hangisini seçersiniz?

BPI Challenge 2019 verilerine örnek bir iş kuralı ekledim. Günde en az 10 sipariş kalemi açıldığında o günü işaretledim. İlk üç ay boyunca sadece mal girişi olup olmadığına bakmak da aynı sonucu verdi. Sonraki dokuz ayda bu ikinci kural 14 günü yanlış sınıflandırdı.

DiffToRule iki kuralın ayrıştığı bir durumu bulup soruyor. On sipariş kalemi açıldıysa ve hiç mal girişi olmadıysa o günü işaretlemeli miyiz?

Takvimde kuralı değiştirip hangi günlerin etkilendiğini görebilirsiniz. https://codercor.github.io/difftorule/
