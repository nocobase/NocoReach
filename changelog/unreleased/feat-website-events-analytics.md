## Events: first-class GA4 event and progressive funnel analysis

- Added **Site & product › Events** (`/events`), placing GA4 event and conversion analysis right after Traffic with human-traffic and host filtering.
- Organized events into a 4-stage progressive visitor journey (**Deep attention**, **Active evaluation**, **Hands-on adoption**, and **Commercial conversion**) plus **Friction & errors**, with OR-deduplicated session counts per stage and funnel step.
- Added human-readable localized event names, plain-language descriptions, and parameter value labels across both **Events** and **Traffic › Events**, along with per-project customization of event names, notes, tiers, and custom funnels.
- Added V3 vs V2 site-group filtering (across **Traffic** and **Events**) and a side-by-side V3 vs V2 conversion comparison table, plus built-in recognition for WeChat consultation QR scans (`wechat_qr_scan`) and Customer Portal commercial milestones.
- Added single-event attribution across acquisition channels (with channel conversion rates), sources and AI assistants, landing pages, triggering pages, and registered GA4 custom dimensions, plus GA4 tracking readiness diagnostics and Online Agent `events` queries.
- Extended the GA4 site-search growth rule to read `doc_search` alongside `view_search_results`.
