// Line icons for system parts, drawn in a 64×64 box with round strokes (engine.css .ic).
// A storyboard names one with `icon`; nodes without one get an icon guessed from their label.
"use strict";

const ICONS = (() => {
  const C = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  const gear = () => {
    const pts = [];
    for (let k = 0; k < 32; k++) {
      const a = ((k + 0.5) / 32) * Math.PI * 2, r = Math.floor(k / 2) % 2 === 0 ? 23 : 16.5;
      pts.push(`${(32 + Math.cos(a) * r).toFixed(1)} ${(32 + Math.sin(a) * r).toFixed(1)}`);
    }
    return `M${pts.join(" L")}Z ${C(32, 32, 7)}`;
  };
  return {
    user: `${C(32, 21, 10)} M13 54c2-11 10-17 19-17s17 6 19 17`,
    users: `${C(24, 22, 8)} M8 52c1-9 7-14 16-14s15 5 16 14 M42 14a8 8 0 1 1 0 16 M46 38c6 1 10 6 11 14`,
    phone: "M23 7h18a4 4 0 0 1 4 4v42a4 4 0 0 1-4 4H23a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4Z M29 50h6",
    browser: "M10 12h44a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4Z M6 23h52 M13 17.5h1 M19 17.5h1",
    server: "M12 9h40a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3Z M12 36h40a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V39a3 3 0 0 1 3-3Z M18 18.5h1 M18 45.5h1 M28 18.5h18 M28 45.5h18",
    database: "M12 15c0-4 9-7 20-7s20 3 20 7-9 7-20 7-20-3-20-7Z M12 15v34c0 4 9 7 20 7s20-3 20-7V15 M12 32c0 4 9 7 20 7s20-3 20-7",
    cache: "M37 6 16 36h14l-4 22 22-32H34l3-20Z",
    queue: "M6 21h52v22H6Z M19 21v22 M32 21v22 M45 21v22",
    balancer: `M32 7v14 M32 21 14 38 M32 21v19 M32 21l18 17 ${C(14, 44, 5)} ${C(32, 46, 5)} ${C(50, 44, 5)}`,
    globe: `${C(32, 32, 24)} M8 32h48 M32 8c-8 7-11 15-11 24s3 17 11 24 M32 8c8 7 11 15 11 24s-3 17-11 24`,
    cloud: "M19 48h28a11 11 0 0 0 2-22 15 15 0 0 0-28-4A13 13 0 0 0 19 48Z",
    bucket: "M10 17c0-4 10-6 22-6s22 2 22 6-10 6-22 6-22-2-22-6Z M10 17l5 35c1 3 8 5 17 5s16-2 17-5l5-35",
    worker: gear(),
    service: `M32 7 53 19v26L32 57 11 45V19Z ${C(32, 32, 8)}`,
    lock: "M17 29h30a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3V32a3 3 0 0 1 3-3Z M22 29v-8a10 10 0 0 1 20 0v8 M32 39v7",
    shield: "M32 6 52 13v16c0 13-8 23-20 29C20 52 12 42 12 29V13Z M24 31l6 6 11-12",
    clock: `${C(32, 32, 23)} M32 18v14l9 6`,
    search: `${C(28, 28, 16)} M40 40l15 15`,
    model: "M30 7c2 13 8 19 21 21-13 2-19 8-21 21-2-13-8-19-21-21 13-2 19-8 21-21Z M50 42c.7 4 2.3 5.3 6 6-3.7.7-5.3 2-6 6-.7-4-2.3-5.3-6-6 3.7-.7 5.3-2 6-6Z",
    shard: `${C(32, 32, 23)} M32 32V9 M32 32l20 11 M32 32 12 43`,
    file: "M16 7h22l10 10v40H16Z M38 7v10h10 M23 29h18 M23 37h18 M23 45h12",
    message: "M8 16h48v32H8Z M8 18l24 17 24-17",
    leader: "M10 47 14 20l12 12 6-16 6 16 12-12 4 27Z M10 55h44",
    key: `${C(20, 32, 11)} M31 32h25 M48 32v9 M56 32v7`,
    bell: "M20 44V30a12 12 0 0 1 24 0v14l5 5H15Z M28 55h8",
  };
})();

/** The icon a node gets when the storyboard doesn't name one. */
function guessIcon(label) {
  const s = String(label || "").toLowerCase();
  const rules = [
    [/users|clients|customers|people/, "users"], [/user|client|customer|person|you\b/, "user"], [/phone|mobile|ios|android/, "phone"],
    [/browser|web|frontend|ui\b/, "browser"], [/cache|redis|memcache/, "cache"], [/queue|kafka|stream|topic|bus|sqs|log\b/, "queue"],
    [/balancer|\blb\b|gateway|proxy|router|ingress/, "balancer"], [/db|database|sql|postgres|mysql|mongo|dynamo|cassandra|table/, "database"],
    [/cdn|edge|region|dns|internet/, "globe"], [/cloud/, "cloud"], [/storage|s3|blob|bucket|object|disk/, "bucket"],
    [/worker|consumer|job|processor|cron/, "worker"], [/lock|mutex/, "lock"], [/auth|security|firewall/, "shield"],
    [/search|index/, "search"], [/model|llm|\bai\b|gpu|embedding/, "model"], [/shard|partition/, "shard"],
    [/leader|primary|master/, "leader"], [/file|wal|document/, "file"], [/message|event|email|notification/, "message"],
    [/key|hash|token/, "key"], [/timer|clock|ttl|time/, "clock"], [/api|service|app|backend/, "service"],
  ];
  for (const [re, icon] of rules) if (re.test(s)) return icon;
  return "server";
}
