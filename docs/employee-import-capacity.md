# Employee import capacity configuration

Parallel hashing is opt-in. The default is one thread and a one-vCPU Celery
quota. Only the asynchronous employee import's new-user password preparation
uses threads. Existing users, synchronous CLI imports, dry runs, permission
checks, and the final atomic database write retain their original semantics.
No password algorithm or work factor is changed.

## Deployment parameters

Set these in the environment or Compose env file **when deploying**. Do not
change live containers merely to record these parameters in the repository.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CELERY_CPU_LIMIT` | `1.0` | Compose CPU quota for Celery |
| `CELERY_MEMORY_LIMIT` | `512m` | Compose memory limit for Celery |
| `EMPLOYEE_IMPORT_HASH_THREADS` | `1` | `1`–`4`, or `auto` |
| `EMPLOYEE_IMPORT_SOFT_TIMEOUT` | `5400` | Soft task time limit, seconds |
| `EMPLOYEE_IMPORT_HARD_TIMEOUT` | `5700` | Hard task time limit, seconds |
| `EMPLOYEE_IMPORT_RECOVERY_TIMEOUT` | `7200` | Processing job expiration, seconds |

`auto` is capped at four threads and the visible CPU affinity and cgroup v2
quota. Fractional quotas are rounded down, with a minimum of one thread. On
Linux, unsupported or unreadable cgroup layouts fall back to one. Auto does
not discover spare capacity from other workloads or automatically resize
containers. The deployment operator chooses the CPU and memory budget.

Example opt-in profiles (illustrative, not measured production guarantees):

```dotenv
# Shared 4-vCPU host, leave capacity for web/database services
CELERY_CPU_LIMIT=2.0
CELERY_MEMORY_LIMIT=512m
EMPLOYEE_IMPORT_HASH_THREADS=auto
```

```dotenv
# Dedicated or larger host, after load testing
CELERY_CPU_LIMIT=4.0
CELERY_MEMORY_LIMIT=1024m
EMPLOYEE_IMPORT_HASH_THREADS=auto
```

Celery concurrency remains one. Each job still validates first, generates
hashes outside the database transaction, and rechecks authorization and
account identity before one atomic write. The pool keeps only one batch in
flight to avoid queueing the whole workbook on timeout.

Keep the same timeouts on backend, worker, and the recovery command. Recovery
must be at least 300 seconds after the hard timeout and below 24 hours. Redis
broker visibility is derived from recovery plus 300 seconds. A larger timeout
is not proof that the 2,000-row cap is achievable on every machine. Benchmark
new accounts on the target hardware before increasing the configured quota.
Stop and drain jobs before a future worker replacement, since the current
Compose shutdown grace is not the task time limit. Do not replay abandoned
imports automatically.

The repository Compose files forward these parameters. External staging
Compose/overrides, reverse-proxy limits, and periodic recovery scheduling need
separate review before release. No external deployment configuration is
changed by this source patch.

## Recorded isolated benchmark

On the 4-vCPU lab host, 499 new accounts took 728.973 seconds of worker time;
reimporting the same accounts took 0.254 seconds. A separate 20-hash test with
PBKDF2-SHA256 at 1,500,000 iterations took 22.235 seconds with one thread and
14.030 seconds with two, at a two-vCPU container quota. These are isolated
measurements, not a full end-to-end benchmark of the parallel implementation.
