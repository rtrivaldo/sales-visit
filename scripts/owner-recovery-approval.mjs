import { createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  authorizationPayload,
  privateJson,
  privatePath,
  stable,
  RecoveryError,
  digestFile,
} from "./owner-recovery.mjs";
export async function approvalMain(action, args) {
  const options = {};
  for (const arg of args) {
    const m = /^--([a-z-]+)=(.+)$/.exec(arg);
    if (!m || options[m[1]])
      throw new RecoveryError("invalid_approval_arguments");
    options[m[1]] = m[2];
  }
  const allowed = {
    prepare: [
      "plan",
      "identity-proof",
      "backup",
      "freeze",
      "reason",
      "mode",
      "historical-evidence",
      "out",
    ],
    sign: ["payload", "key", "key-id", "out"],
    assemble: ["payload", "signature-a", "signature-b", "out"],
  }[action];
  if (!allowed || Object.keys(options).some((k) => !allowed.includes(k)))
    throw new RecoveryError("invalid_approval_arguments");
  privatePath(options.out);
  let result;
  if (action === "prepare") {
    for (const k of ["identity-proof", "backup", "freeze", "reason"])
      privatePath(options[k]);
    result = authorizationPayload(privateJson(options.plan), {
      identityProof: readFileSync(options["identity-proof"]),
      backup: await digestFile(options.backup),
      freeze: readFileSync(options.freeze),
      reason: readFileSync(options.reason, "utf8").trim(),
      mode: options.mode ?? "break_glass",
      historicalEvidence: options["historical-evidence"]
        ? (privatePath(options["historical-evidence"]),
          readFileSync(options["historical-evidence"]))
        : undefined,
    });
  } else if (action === "sign") {
    privatePath(options.key);
    const key = createPrivateKey(readFileSync(options.key));
    if (key.asymmetricKeyType !== "ed25519")
      throw new RecoveryError("ed25519_key_required");
    result = {
      keyId: options["key-id"],
      signature: sign(
        null,
        Buffer.from(stable(privateJson(options.payload))),
        key
      ).toString("base64"),
    };
  } else
    result = {
      payload: privateJson(options.payload),
      signatures: [
        privateJson(options["signature-a"]),
        privateJson(options["signature-b"]),
      ],
    };
  writeFileSync(options.out, JSON.stringify(result, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await approvalMain(process.argv[2], process.argv.slice(3));
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "owner_recovery_approval",
        status: "blocked",
        classification:
          error instanceof RecoveryError
            ? error.code
            : "approval_infrastructure",
      })
    );
    process.exitCode = 1;
  }
}
