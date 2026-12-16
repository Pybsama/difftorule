const literal = JSON.stringify;
const field = (name, value) => literal(JSON.stringify(name) + ":") + " " + value;
const object = fields => '"{" ' + fields.join(' "," ') + ' "}"';
const enumOf = names => "(" + names.map(x => literal(JSON.stringify(x))).join(" | ") + ")";

// Constrain shape and row alignment only. No expected labels, decisions or quantities.
export function grammarFor(input) {
  const rules = [
    'bool ::= "true" | "false"',
    String.raw`char ::= [^"\\\x00-\x1f] | "\\" ["\\/bfnrt]`,
    'text ::= "\\"" char{0,48} "\\""',
    'reason ::= "\\"" char{1,144} "\\""',
    'quote ::= "\\"" char{0,256} "\\""',
  ];
  let fields;
  if (input.followUpAfterMarch) {
    const count = [input.march, input.followUpAfterMarch].reduce((n, csv) => n + csv.trim().split("\n").length - 1, 0);
    rules.push("label ::= " + enumOf(["FLAG", "NORMAL"]));
    fields = [field("ambiguous", "bool"), field("reason", "reason"),
      field("predictions", `"[" label ("," label){${count - 1}} "]"`)];
  } else if (input.training) {
    const keys = input.march.trim().split("\n").slice(1).map(row => row.split(",")[0]);
    rules.push("values ::= " + object(input.targets.map(name => field(name, "text"))));
    const rows = keys.map(key => object([field("key", literal(JSON.stringify(key))),
      field("permission", enumOf(["ALLOW", "REVIEW", "BLOCK"])), field("reason", "reason"), field("values", "values")]));
    fields = [field("predictions", '"[" ' + rows.join(' "," ') + ' "]"')];
  } else {
    rules.push('num ::= "-"? ("0" | [1-9] [0-9]{0,10}) ("." [0-9]{1,6})?',
      'values ::= "{" (text ":" text ("," text ":" text){0,5})? "}"');
    fields = [field("evidenceId", "text"), field("quotedSpan", "quote"),
      field("extractedQuantities", '"[" (num ("," num){0,5})? "]"'),
      field("expectedTotalQuantity", "num"), field("conflictingEvidenceIds", '"[" (text ("," text){0,5})? "]"'),
      field("abstained", "bool"), field("reason", "reason"), field("proposedValues", "values")];
  }
  return ["root ::= " + object(fields), ...rules].join("\n") + "\n";
}
