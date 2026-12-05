// Extends app.json with values that must not live in git.
// google-services.json (Firebase client config for FCM push) is gitignored:
// locally it is read from mobile/google-services.json, and on EAS from the
// GOOGLE_SERVICES_JSON file variable (see "Push notifications setup" in DEVELOPER_GUIDE.md).
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
});
