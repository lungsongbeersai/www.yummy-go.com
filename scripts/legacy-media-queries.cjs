// Safari 15.0 understands nested CSS3 media groups, but not MQ4 range or
// boolean conditions. Lightning parses the grammar; distribute its AST rather
// than rounding strict bounds or splitting parentheses with regular expressions.
function legacyMediaQueries(root, postcss, transform) {
  const printed = new Map();
  function feature(value) {
    const key = JSON.stringify(value);
    if (!printed.has(key)) {
      const result = transform({
        filename: "native-media-feature.css", code: Buffer.from("@media all { .probe { --probe: 1 } }"),
        visitor: { MediaQuery(query) { return { ...query, condition: { type: "feature", value } }; } },
      });
      printed.set(key, postcss.parse(result.code.toString()).first.params);
    }
    return printed.get(key);
  }
  function combine(left, right) {
    if (left.length * right.length > 64) throw new Error("Native media query expansion exceeds 64 alternatives");
    return left.flatMap(a => right.map(b => [...a, ...b]));
  }
  const reverse = {
    "less-than": "greater-than", "less-than-equal": "greater-than-equal",
    "greater-than": "less-than", "greater-than-equal": "less-than-equal", equal: "equal",
  };
  function alternatives(condition, negate = false) {
    if (!condition) return negate ? [] : [[]];
    if (condition.type === "not") return alternatives(condition.value, !negate);
    if (condition.type === "operation") {
      const intersection = (condition.operator === "and") !== negate;
      const branches = condition.conditions.map(child => alternatives(child, negate));
      return intersection ? branches.reduce(combine, [[]]) : branches.flat();
    }
    if (condition.type !== "feature") throw new Error("Unsupported native media condition");
    const value = condition.value;
    if (value.type === "interval") {
      return alternatives({ type: "operation", operator: "and", conditions: [
        { type: "feature", value: { type: "range", name: value.name, operator: reverse[value.startOperator], value: value.start } },
        { type: "feature", value: { type: "range", name: value.name, operator: value.endOperator, value: value.end } },
      ] }, negate);
    }
    if (value.type === "range") {
      const minimum = value.operator === "greater-than-equal" || value.operator === "less-than";
      const strict = value.operator === "greater-than" || value.operator === "less-than";
      const name = value.operator === "equal" ? value.name : `${minimum ? "min" : "max"}-${value.name}`;
      return [[{ query: feature({ type: "plain", name, value: value.value }), negate: negate !== strict }]];
    }
    return [[{ query: feature(value), negate }]];
  }

  const rules = [];
  root.walkAtRules("media", rule => { rules.push(rule); });
  // Normalize children before a parent is cloned into its OR alternatives.
  for (const rule of rules.reverse()) {
    if (!/[<>=]|\bor\b|\bnot\s*\(/.test(rule.params)) continue;
    const queries = [];
    transform({
      filename: "native-media-query.css", code: Buffer.from(`@media ${rule.params} { .probe { --probe: 1 } }`),
      visitor: { MediaQuery(query) { queries.push(query); } },
      errorRecovery: false,
    });
    const replacements = [];
    for (const query of queries) {
      // A media type is a condition too; apply De Morgan when the complete
      // query has a `not` qualifier rather than negating only its features.
      const negate = query.qualifier === "not";
      const branches = alternatives(query.condition, negate);
      if (negate && query.mediaType !== "all") branches.push([{ query: query.mediaType, negate: true }]);
      for (const branch of branches) {
        const positive = branch.filter(part => !part.negate).map(part => part.query);
        if (!negate && query.mediaType !== "all") positive.unshift(query.mediaType);
        const conditions = positive.length ? [positive.join(" and ")] : [];
        conditions.push(...branch.filter(part => part.negate).map(part =>
          part.query.startsWith("(") ? `not all and ${part.query}` : `not ${part.query}`));
        let copy = rule.clone({ params: conditions.pop() || "all" });
        while (conditions.length) copy = postcss.atRule({ name: "media", params: conditions.pop() }).append(copy);
        replacements.push(copy);
      }
    }
    rule.replaceWith(...replacements);
  }
}

module.exports = { legacyMediaQueries };
