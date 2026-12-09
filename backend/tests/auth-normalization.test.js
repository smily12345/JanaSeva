const test=require('node:test');
const assert=require('node:assert/strict');
const {z}=require('zod');
const normalizeEmail=require('../src/utils/normalizeEmail');

const emailSchema=z.string().trim().email().max(254).transform(normalizeEmail);

test('registration and login email normalization trims whitespace and lowercases consistently',()=>{
 assert.equal(emailSchema.parse('  Citizen.Test@Example.org  '),'citizen.test@example.org');
 assert.equal(emailSchema.parse('citizen.test@example.org'),'citizen.test@example.org');
 assert.throws(()=>emailSchema.parse('not-an-email'));
});
