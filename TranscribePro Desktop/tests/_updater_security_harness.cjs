function assertUpdateFeedIsSecure(feed, envName) {
  let parsed;
  try { parsed = new URL(feed); }
  catch (e) { throw new Error("[" + envName + "] is not a valid URL: " + feed); }
  if (parsed.protocol === "https:") return;
  if (parsed.protocol === "file:") { console.warn("file:// accepted for dev"); return; }
  throw new Error("must use https://, got " + parsed.protocol);
}
module.exports = { assertUpdateFeedIsSecure };
