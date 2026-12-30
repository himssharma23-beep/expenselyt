'use strict';

// Fixed-OTP login for Apple and Google app reviewers, who cannot receive our SMS.
//
// Society portal: works for one phone number in one society, and only when all three are set:
//   SOCIETY_DEMO_PHONE       10-digit mobile number of the demo member
//   SOCIETY_DEMO_OTP         6-digit code to give the reviewers
//   SOCIETY_DEMO_SOCIETY_ID  id of the society that holds sample data only
//
// Tenant portal: works for one phone number in one building, and only when all three are set:
//   TENANT_DEMO_PHONE        10-digit mobile number of the demo tenant
//   TENANT_DEMO_OTP          6-digit code to give the reviewers
//   TENANT_DEMO_BUILDING_ID  id of the building that holds sample data only
//
// If anything is missing or malformed, the number gets a normal OTP by SMS.

function lastTenDigits(value) {
  const digits = String(value || '').replace(/\D+/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

function demoOtpFor({ phoneKey, otpKey, scopeKey }, scopeValue, phone, env) {
  const demoPhone = lastTenDigits(env[phoneKey]);
  const demoOtp = String(env[otpKey] || '').trim();
  const demoScopeId = Number(env[scopeKey] || 0);
  if (!demoPhone || !/^\d{6}$/.test(demoOtp)) return '';
  if (!Number.isInteger(demoScopeId) || demoScopeId <= 0) return '';
  if (lastTenDigits(phone) !== demoPhone) return '';
  if (Number(scopeValue) !== demoScopeId) return '';
  return demoOtp;
}

const SOCIETY_KEYS = { phoneKey: 'SOCIETY_DEMO_PHONE', otpKey: 'SOCIETY_DEMO_OTP', scopeKey: 'SOCIETY_DEMO_SOCIETY_ID' };
const TENANT_KEYS = { phoneKey: 'TENANT_DEMO_PHONE', otpKey: 'TENANT_DEMO_OTP', scopeKey: 'TENANT_DEMO_BUILDING_ID' };

function societyDemoOtpFor(member, phone, env = process.env) {
  return demoOtpFor(SOCIETY_KEYS, member?.society_id, phone, env);
}

function tenantDemoOtpFor(tenant, phone, env = process.env) {
  return demoOtpFor(TENANT_KEYS, tenant?.building_id, phone, env);
}

module.exports = { societyDemoOtpFor, tenantDemoOtpFor };
