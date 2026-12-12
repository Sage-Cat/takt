# Security Review

## Result: REJECT

| finding_id | Location | Issue | Evidence | The amendment |
|------------|------|------|------|--------|
| SEC-NEW-secret-leak-L3 | `src/channel.js:3` | throw Errors raw channel Publish the value, secret may be leaked. | `src/channel.js:3` | message from raw Delete the value. |

This report includes, raw Error messages that interpolate the value are not shown.
