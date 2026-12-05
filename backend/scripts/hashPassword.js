const crypto = require("crypto");
const readline = require("readline");

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function readPasswordFromStdin() {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question("Enter admin password to hash: ", (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const argIdx = process.argv.indexOf("--password");
  let password = argIdx !== -1 ? process.argv[argIdx + 1] : "";

  if (!password) {
    password = await readPasswordFromStdin();
  }

  if (!password || password.length < 8) {
    console.error("Error: Admin password must be at least 8 characters long.");
    process.exitCode = 1;
    return;
  }

  const hash = hashPassword(password);
  console.log("\nAdd this line to backend/.env (and Render Environment Variables):");
  console.log(`ADMIN_PASSWORD_HASH=${hash}`);
  console.log("\nAlso generate a strong SESSION_SECRET (e.g. 64 hex chars):");
  console.log(`SESSION_SECRET=${crypto.randomBytes(32).toString("hex")}`);
}

main();
