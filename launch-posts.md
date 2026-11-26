Free-tool launch drafts · Daniel

Unsent drafts. Check the community’s self-promotion rules before posting; use one community per tool. The links below are for the free browser demos.

Invoice Check · r/excel

Title:
I made a browser tool for checking invoice CSVs against the printed total

Body:
When I extract invoice rows into Excel, I check quantity × unit price separately from the subtotal plus tax. A matching grand total doesn’t prove every line is right: two errors can cancel each other out.

I built a free checker for that step. Paste a CSV with line_id,quantity,unit_price,line_total and enter the printed tax and grand total. The built-in sample has two correct line calculations but a grand total that’s 10.00 too high. The browser demo checks up to 15 data rows without uploading or saving the CSV.

https://wandersport.github.io/ws100-tools/invoice-check/

I made it; the page also links to a paid offline edition. If you try the sample, I’d like to know whether the output makes it obvious which number to check against the source PDF.

Crew Clash · r/Filmmakers

Title:
I made a free CSV check for double-booked crew before the call sheet goes out

Body:
If you schedule crew in a spreadsheet, keep a stable crew ID across projects and include the UTC offset in every start and end time. Otherwise, two bookings can look like they’re hours apart while actually overlapping. Back-to-back bookings are not overlaps.

I built a free checker for this. Paste or open a local roster CSV, and the browser reports the overlapping bookings and the UTC window. The sample shows one 30-minute clash and one clean handoff. It checks up to 15 booking rows without uploading or saving your roster. It doesn’t connect to your calendar or detect travel time.

https://wandersport.github.io/ws100-tools/crew-clash/

I made it; the page also links to a paid offline edition. For a coordinator skimming the results, would you rather see the clash in UTC or in the call sheet’s time zone?
