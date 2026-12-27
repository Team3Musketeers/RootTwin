# Sample lists of a company

Three lists as companies export them, with invented numbers, for the page `?ops=connect`:

- `stock_sap_german.txt`: a stock list as SAP writes it to a text file (German, decimal commas, ruled lines)
- `orders_erp.csv`: open customer orders (English, one item delivered in part, one delivered, one cancelled)
- `shifts_french.xlsx`: a shift plan from Excel (French, one row per person, one column per day)

They are read by [erp.ts](../../../frontend/src/ops/erp.ts). No real ERP system was ever connected.
