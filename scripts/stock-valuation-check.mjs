import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = ts.transpileModule(
  readFileSync("src/utils/stockValuation.ts", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } },
).outputText;
const quoteSource = ts.transpileModule(
  readFileSync("src/utils/twelveData.ts", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } },
).outputText;
const instrumentSource = ts.transpileModule(
  readFileSync("src/utils/stockInstruments.ts", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } },
).outputText;
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const quoteModuleUrl = `data:text/javascript;base64,${Buffer.from(quoteSource).toString("base64")}`;
const instrumentModuleUrl = `data:text/javascript;base64,${Buffer.from(instrumentSource).toString("base64")}`;
const {
  calculateOpenStockPositions,
  calculateStockMarketValue,
} = await import(moduleUrl);
const { parseTwelveDataTimeSeries } = await import(quoteModuleUrl);
const { attachStockInstruments } = await import(instrumentModuleUrl);

const positions = calculateOpenStockPositions([
  { position_id: "open", symbol: "Nvidia", action: "建仓", invest_amount: 3 },
  { position_id: "open", symbol: "Nvidia", action: "加仓", invest_amount: 2, start_date: "2026-02-02" },
  { position_id: "open", symbol: "Nvidia", action: "减仓", invest_amount: 1, end_date: "2026-02-03" },
  { position_id: "closed", symbol: "Google", action: "建仓", invest_amount: 4 },
  { position_id: "closed", symbol: "Google", action: "清仓", invest_amount: 4 },
  { position_id: "oversold", symbol: "Google", action: "建仓", invest_amount: 2 },
  { position_id: "oversold", symbol: "Google", action: "减仓", invest_amount: 10 },
  { position_id: "same-day", symbol: "Broadcom", action: "减仓", invest_amount: 1, end_date: "2026-02-05" },
  { position_id: "same-day", symbol: "Broadcom", action: "建仓", invest_amount: 2, start_date: "2026-02-05" },
]);

assert.deepEqual(positions, [
  { positionId: "open", symbol: "Nvidia", shares: 4 },
  { positionId: "same-day", symbol: "Broadcom", shares: 1 },
]);
assert.deepEqual(
  attachStockInstruments(
    [{ positionId: "custom", symbol: "My Custom Stock", shares: 3 }],
    [{ name: "My Custom Stock", api_symbol: "CSTM", exchange: "NASDAQ", quote_currency: "USD" }],
  ),
  [{
    positionId: "custom",
    symbol: "My Custom Stock",
    shares: 3,
    apiSymbol: "CSTM",
    exchange: "NASDAQ",
    quoteCurrency: "USD",
  }],
);
assert.equal(calculateStockMarketValue(4, 201.25, 4.45), 3582.25);
assert.deepEqual(
  parseTwelveDataTimeSeries(
    {
      status: "ok",
      meta: { currency: "USD", exchange: "NASDAQ" },
      values: [{ datetime: "2026-02-20", close: "140.25" }],
    },
    "SKHY",
    "NASDAQ",
  ),
  { date: "2026-02-20", close: 140.25, currency: "USD", exchange: "NASDAQ" },
);
assert.throws(
  () => parseTwelveDataTimeSeries({ status: "error", message: "Invalid symbol" }, "BAD", "NYSE"),
  /Invalid symbol/,
);
assert.throws(() => calculateStockMarketValue(1, 0, 4.45), /positive number/);

console.log("PASS open holdings, closed positions, Twelve Data quotes and MYR valuation");
