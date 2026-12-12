# Capacity test report (local sandbox)

**Measured on:** Linux x86_64 sandbox, Linux 6.1.158, Intel Xeon Processor @ 2.60 GHz, 2 visible vCPUs. This is not the target Windows hardware and storage; rerun using `npm run load:seed` and `npm run load:test` on the actual deployment class before publishing a capacity commitment.

**Workload:** 50,000 synthetic MART products; concurrent authenticated product search requests over HTTP on loopback; warmup requests precede each timed run; one shared test Admin session; in-memory list of response latencies, database on sandbox `/tmp` storage. Search returned product rows via the production API. The measurements are a short 20-second / 10-second smoke load, not a soak test. HTTPS/TLS overhead, WAN/mobile latency, writes, and mixed business operations were not included.

| Simultaneous clients | Run time | Requests | Failures | p50 | p95 | p99 | Max | First >1s |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 25 | 20 s | 2,658 | 0 | 176 ms | 349 ms | 381 ms | 542 ms | None observed |
| 50 | 10 s | 1,311 | 0 | 378 ms | 449 ms | 786 ms | 863 ms | None observed |
| 75 | 10 s | 1,413 | 0 | 537 ms | 601 ms | 1,092 ms | 1,181 ms | 1,092 ms at about 1.5 s into run |

Observed >1-second responses first appeared at 75 concurrent clients in this environment. This is a measured point for this specific synthetic query and machine only, not a safe production capacity threshold. At the required 25 clients, this run stayed below 1 second. Benchmark totals vary and should be repeated; no independent Windows load run was possible here.

**Bottleneck work:** common product searches now try an index-friendly starts-with query before falling back to contains matching; session expiry writes are throttled to minute-granularity to reduce serialized SQLite writes. A before/after 20-second 25-client run moved from 1,690 requests (p95 521 ms, max 3,955 ms) to 2,658 requests (p95 349 ms, max 542 ms). The before run was cold and a warmup was added afterward, so this is indicative rather than a controlled comparative benchmark.
