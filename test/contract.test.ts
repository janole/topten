import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import type { Service } from "./service.ts";
import { startService } from "./service.ts";

let service: Service;
before(async () => { service = await startService(); });
after(async () => { await service.stop(); });

test("health answers ok", async () =>
{
    const response = await fetch(service.url + "/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
});
