#!/usr/bin/env node
// Make a team's own login password, on your computer:
//   cd worker && node scripts/team-password.mjs "Team Name"
// Prints a new random password (give it to that team's owner) and the command that stores its
// hash in the Worker's KV. Only the hash goes to Cloudflare; the password is shown once, here.
// Storing it logs that team out everywhere; other teams are untouched.
import { randomInt } from "node:crypto";
import { PasswordHash } from "../src/password-hash.js";

// No 0/O, 1/l/I: easy to read out and type. 20 characters from 31 = about 99 bits.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const GROUPS = 4;
const GROUP_LENGTH = 5;

function randomPassword() {
  const groups = [];
  for (let g = 0; g < GROUPS; g++) {
    let s = "";
    for (let i = 0; i < GROUP_LENGTH; i++) s += ALPHABET[randomInt(ALPHABET.length)];
    groups.push(s);
  }
  return groups.join("-");
}

const team = process.argv[2];
if (!team || process.argv.length > 3) {
  console.error('Usage: node scripts/team-password.mjs "Team Name"   (the name exactly as on ESPN)');
  process.exit(1);
}
const password = randomPassword();
const hash = await PasswordHash.create(password);
const quoted = s => `'${s.replace(/'/g, `'\\''`)}'`;

console.log(`Team:      ${team}`);
console.log(`Password:  ${password}   (give this to the team; it isn't stored anywhere)`);
console.log(`Hash:      ${hash}`);
console.log();
console.log("Store it (from the worker folder):");
console.log(`  npx wrangler kv key put --binding KV --remote ${quoted(`team-password:${team}`)} ${quoted(hash)}`);
