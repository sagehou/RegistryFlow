import test from "node:test";
import assert from "node:assert/strict";
import { guide, sample, catalogs } from "./clients.ts";
const url = new URL("https://reg.example.com:8443/path?foo=bar");
test("only Docker Hub offers a Docker Engine mirror", () => {
  for (const id of Object.keys(catalogs)) {
    const c = guide(id, true, url, sample(id));
    assert.ok(c.valid);
    assert.equal(c.tools[0].blocks.length, id === "docker.io" ? 2 : 1);
    assert.equal(
      c.image,
      "reg.example.com:8443/" +
        (id === "docker.io" ? "" : id + "/") +
        sample(id),
    );
    assert.match(
      c.tools.find((t) => t.label === "K3s").blocks[0].code,
      /https:\/\/reg\.example\.com:8443"/,
    );
  }
  assert.equal(
    guide("docker.io", true, url, "nginx:1.28").image,
    "reg.example.com:8443/library/nginx:1.28",
  );
});
test("dedicated hosts never duplicate the source registry", () => {
  const c = guide("ghcr.io", false, url, "ghcr.io/org/app:v2");
  assert.equal(c.image, "reg.example.com:8443/org/app:v2");
  assert.equal(c.tools[0].blocks[0].code, "docker pull " + c.image);
});
test("reject malformed paths and keep HTTP explicit", () => {
  const local = new URL("http://localhost:5500");
  for (const name of [
    "",
    "a/b; echo",
    "a/b\nfoo",
    "other.example/a/b",
    "$(id)",
    "../../x",
  ]) {
    assert.equal(guide("ghcr.io", true, local, name).valid, false);
  }
  const c = guide("docker.io", true, local, "busybox");
  assert.equal(c.tools[0].blocks.length, 1);
  assert.match(
    c.tools.find((t) => t.label === "containerd").blocks[0].code,
    /http:\/\/localhost:5500/,
  );
});
