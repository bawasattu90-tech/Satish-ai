const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_123";
const BOB_UID = "bob_456";
const OWNER_UID = "owner_satish_uid";
const OPS_ADMIN_UID = "ops_admin_uid";
const FINANCE_UID = "finance_reviewer_uid";
const INTRUDER_UID = "intruder_uid";
const OWNER_EMAIL = "kukretisatish8@gmail.com";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function ownerDb() {
  return testEnv.authenticatedContext(OWNER_UID, {
    email: OWNER_EMAIL,
    email_verified: true,
  }).firestore();
}

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated user cannot read or write any workspace collection", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const past = new Date(Date.now() - 1000);

  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("invoices").get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("bookings").get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("customers").get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("notes").get());

  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("invoices").doc("inv_1").set({
      userId: ALICE_UID,
      customerName: "Aarav",
      title: "Consultation",
      amount: 500,
      status: "PENDING",
      category: "BUSINESS",
      createdAt: past,
      updatedAt: past,
    })
  );
});

test("Owner can create, list, partial update, and delete invoices", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const invoicesRef = aliceDb.collection("users").doc(ALICE_UID).collection("invoices");

  await assertSucceeds(
    invoicesRef.doc("inv_1").set({
      userId: ALICE_UID,
      customerName: "Riya Sharma",
      title: "Website Redesign Deposit",
      amount: 12500.5,
      status: "PENDING",
      category: "BUSINESS",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(invoicesRef.get());

  await assertSucceeds(
    invoicesRef.doc("inv_1").update({
      status: "PAID",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  await assertSucceeds(
    invoicesRef.doc("inv_1").update({
      customerName: "Riya Sharma",
      customerPhone: "+91 9876543210",
      title: "Website Redesign Final",
      amount: 25000,
      status: "PAID",
      category: "BUSINESS",
      notes: "Paid via UPI",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  await assertFails(
    invoicesRef.doc("inv_2").set({
      id: "inv_2",
      userId: ALICE_UID,
      customerName: "Ghost",
      title: "Test",
      amount: 100,
      status: "PENDING",
      category: "BUSINESS",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertFails(
    invoicesRef.doc("inv_1").update({
      createdAt: new Date(Date.now() - 200),
      updatedAt: new Date(Date.now() - 200),
    })
  );

  await assertSucceeds(invoicesRef.doc("inv_1").delete());
});

test("Owner can create, update trackingStage, and read bookings", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const bookingsRef = aliceDb.collection("users").doc(ALICE_UID).collection("bookings");

  await assertSucceeds(
    bookingsRef.doc("bk_1").set({
      userId: ALICE_UID,
      customerName: "Kabir Verma",
      serviceTitle: "Custom Tailoring Order #42",
      scheduledTime: "Tomorrow, 5:00 PM",
      location: "Main Studio",
      trackingStage: "BOOKED",
      category: "BUSINESS",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    bookingsRef.doc("bk_1").update({
      trackingStage: "IN_PROGRESS",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  await assertSucceeds(bookingsRef.get());
});

test("Owner can manage customers and notes with pinned boolean", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const customersRef = aliceDb.collection("users").doc(ALICE_UID).collection("customers");
  const notesRef = aliceDb.collection("users").doc(ALICE_UID).collection("notes");

  await assertSucceeds(
    customersRef.doc("cust_1").set({
      userId: ALICE_UID,
      name: "Meera Patel",
      phone: "+91 9988776655",
      email: "meera@example.com",
      tag: "VIP",
      notes: "Prefers evening deliveries",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    notesRef.doc("note_1").set({
      userId: ALICE_UID,
      title: "Restock Packaging",
      content: "Order 200 kraft boxes before Friday.",
      category: "BUSINESS",
      pinned: false,
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    notesRef.doc("note_1").update({
      pinned: true,
      updatedAt: new Date(Date.now() - 1000),
    })
  );
});

test("Cross-user access is strictly denied across all user collections", async () => {
  const created = new Date(Date.now() - 10000);
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const bobDb = context.firestore();
    await bobDb.collection("users").doc(BOB_UID).collection("invoices").doc("b_inv").set({
      userId: BOB_UID,
      customerName: "Bob Client",
      title: "Secret Bill",
      amount: 999,
      status: "PAID",
      category: "BUSINESS",
      createdAt: created,
      updatedAt: created,
    });
  });

  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  await assertFails(aliceDb.collection("users").doc(BOB_UID).collection("invoices").get());
  await assertFails(aliceDb.collection("users").doc(BOB_UID).collection("invoices").doc("b_inv").get());
});

// --- SUPER ADMIN RED TEAM & BACKEND ENFORCEMENT TESTS ---

test("Super Admin: Spoofed unverified owner email & unauthorized users are blocked from all admin controls", async () => {
  const spoofedDb = testEnv.authenticatedContext(INTRUDER_UID, {
    email: OWNER_EMAIL,
    email_verified: false,
  }).firestore();
  const intruderDb = testEnv.authenticatedContext(INTRUDER_UID, {
    email: "attacker@gmail.com",
    email_verified: true,
  }).firestore();
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const now = new Date(Date.now() - 1000);

  // Unauthenticated cannot list platform_controls or read sensitive collections
  await assertFails(unauthDb.collection("platform_controls").get());
  await assertFails(unauthDb.collection("owner_security").doc("config").get());
  await assertFails(unauthDb.collection("audit_logs").get());
  await assertFails(unauthDb.collection("payment_ledger").get());
  await assertFails(unauthDb.collection("platform_backups").get());

  // Spoofed email (email_verified: false) MUST fail every owner privilege
  await assertFails(
    spoofedDb.collection("platform_controls").doc("global").set({
      kukRideEnabled: false,
      kukShopEnabled: false,
      newBookingsEnabled: false,
      checkoutPaused: true,
      maintenanceMode: true,
      maintenanceMessage: "Hacked",
      rideCommissionPercent: 10,
      shopCommissionPercent: 5,
      updatedByUid: INTRUDER_UID,
      updatedByEmail: OWNER_EMAIL,
      updatedAt: now,
    })
  );
  await assertFails(spoofedDb.collection("owner_security").doc("config").get());
  await assertFails(
    spoofedDb.collection("admin_roles").doc(INTRUDER_UID).set({
      targetUid: INTRUDER_UID,
      email: OWNER_EMAIL,
      displayName: "Spoof",
      role: "OWNER",
      active: true,
      grantedByEmail: OWNER_EMAIL,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Regular signed-in intruder cannot write platform_controls, audit_logs, backups, or self-assign RBAC role
  await assertFails(intruderDb.collection("platform_controls").doc("global").set({
    kukRideEnabled: false,
    kukShopEnabled: true,
    newBookingsEnabled: true,
    checkoutPaused: false,
    maintenanceMode: false,
    maintenanceMessage: "",
    rideCommissionPercent: 10,
    shopCommissionPercent: 5,
    updatedByUid: INTRUDER_UID,
    updatedByEmail: "attacker@gmail.com",
    updatedAt: now,
  }));
  await assertFails(intruderDb.collection("audit_logs").doc("log_spoof").set({
    actorUid: INTRUDER_UID,
    actorEmail: "attacker@gmail.com",
    actorRole: "OWNER",
    action: "SPOOF",
    targetType: "SYSTEM",
    targetId: "global",
    summary: "Spoof",
    createdAt: now,
  }));
  await assertFails(intruderDb.collection("owner_security").doc("config").set({
    ownerEmail: OWNER_EMAIL,
    ownerUid: INTRUDER_UID,
    pinHash: "abc",
    pinSalt: "def",
    totpEnabled: false,
    totpSecretBase32: "ABC",
    recoveryCodeHashes: [],
    trustedDeviceIds: ["dev1"],
    updatedAt: now,
  }));

  // Non-owner CAN ONLY emit a BLOCKED_UNAUTHORIZED security alert for their own UID (cannot forge SUCCESS)
  await assertFails(
    intruderDb.collection("login_alerts").doc("alert_forged").set({
      actorUid: INTRUDER_UID,
      actorEmail: "attacker@gmail.com",
      deviceId: "dev_1",
      deviceName: "Pixel",
      outcome: "SUCCESS",
      reason: "Forged success",
      createdAt: now,
    })
  );
  await assertSucceeds(
    intruderDb.collection("login_alerts").doc("alert_blocked_1").set({
      actorUid: INTRUDER_UID,
      actorEmail: "attacker@gmail.com",
      deviceId: "dev_1",
      deviceName: "Pixel",
      outcome: "BLOCKED_UNAUTHORIZED",
      reason: "Unauthorized Google account blocked from Super Admin",
      createdAt: now,
    })
  );
});

test("Super Admin: Verified Owner manages emergency controls, owner security, RBAC, service areas, suspensions, and backups", async () => {
  const db = ownerDb();
  const past = new Date(Date.now() - 5000);

  // 1. Platform emergency controls
  await assertSucceeds(
    db.collection("platform_controls").doc("global").set({
      kukRideEnabled: true,
      kukShopEnabled: true,
      newBookingsEnabled: true,
      checkoutPaused: false,
      maintenanceMode: false,
      maintenanceMessage: "Scheduled upgrade in progress",
      rideCommissionPercent: 10.0,
      shopCommissionPercent: 5.0,
      updatedByUid: OWNER_UID,
      updatedByEmail: OWNER_EMAIL,
      updatedAt: past,
    })
  );
  // Delete is always forbidden
  await assertFails(db.collection("platform_controls").doc("global").delete());

  // 2. Owner security vault config (2FA + PBKDF2 PIN + recovery hashes)
  await assertSucceeds(
    db.collection("owner_security").doc("config").set({
      ownerEmail: OWNER_EMAIL,
      ownerUid: OWNER_UID,
      pinHash: "pbkdf2_hash_sample",
      pinSalt: "salt_sample",
      totpEnabled: true,
      totpSecretBase32: "JBSWY3DPEHPK3PXP",
      recoveryCodeHashes: ["salt1:hash1", "salt2:hash2"],
      trustedDeviceIds: ["device_owner_1"],
      updatedAt: past,
    })
  );
  await assertSucceeds(db.collection("owner_security").doc("config").get());

  // 3. RBAC role assignment by verified owner
  await assertSucceeds(
    db.collection("admin_roles").doc(OPS_ADMIN_UID).set({
      targetUid: OPS_ADMIN_UID,
      email: "ops.staff@example.com",
      displayName: "Tiuni Ops Lead",
      role: "OPS_ADMIN",
      active: true,
      grantedByEmail: OWNER_EMAIL,
      createdAt: past,
      updatedAt: past,
    })
  );
  await assertSucceeds(
    db.collection("admin_roles").doc(FINANCE_UID).set({
      targetUid: FINANCE_UID,
      email: "finance@example.com",
      displayName: "Finance Auditor",
      role: "FINANCE_REVIEWER",
      active: true,
      grantedByEmail: OWNER_EMAIL,
      createdAt: past,
      updatedAt: past,
    })
  );
  await assertFails(db.collection("admin_roles").doc(OPS_ADMIN_UID).delete());

  // Delegated OPS_ADMIN can toggle emergency controls, CANNOT read owner_security or create backups
  const opsDb = testEnv.authenticatedContext(OPS_ADMIN_UID, {
    email: "ops.staff@example.com",
    email_verified: true,
  }).firestore();
  await assertSucceeds(
    opsDb.collection("platform_controls").doc("global").update({
      newBookingsEnabled: false,
      updatedByUid: OPS_ADMIN_UID,
      updatedByEmail: "ops.staff@example.com",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  await assertFails(opsDb.collection("owner_security").doc("config").get());
  await assertFails(
    opsDb.collection("platform_backups").doc("bk_ops_forbidden").set({
      trigger: "MANUAL",
      createdByUid: OPS_ADMIN_UID,
      createdByEmail: "ops.staff@example.com",
      sha256Checksum: "1234567890abcdef1234567890abcdef",
      summary: "Attempted backup",
      payloadSizeBytes: 120,
      snapshotPayload: "{\"test\":true}",
      createdAt: past,
    })
  );

  // FINANCE_REVIEWER CANNOT change emergency controls or suspend users
  const financeDb = testEnv.authenticatedContext(FINANCE_UID, {
    email: "finance@example.com",
    email_verified: true,
  }).firestore();
  await assertFails(
    financeDb.collection("platform_controls").doc("global").update({
      maintenanceMode: true,
      updatedByUid: FINANCE_UID,
      updatedByEmail: "finance@example.com",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // 4. Service areas across India
  await assertSucceeds(
    db.collection("service_areas").doc("area_dehradun").set({
      cityOrTown: "Dehradun",
      district: "Dehradun",
      state: "Uttarakhand",
      lat: 30.3165,
      lng: 78.0322,
      radiusKm: 45,
      kukRideActive: true,
      kukShopActive: true,
      updatedByUid: OWNER_UID,
      createdAt: past,
      updatedAt: past,
    })
  );
  await assertFails(db.collection("service_areas").doc("area_dehradun").delete());

  // 5. User suspension
  await assertSucceeds(
    db.collection("user_suspensions").doc("DRIVER_drv_1").set({
      entityType: "DRIVER",
      entityId: "drv_1",
      displayName: "Test Driver",
      phoneMasked: "******4321",
      suspended: true,
      reason: "Safety complaint under review",
      updatedByUid: OWNER_UID,
      updatedByEmail: OWNER_EMAIL,
      createdAt: past,
      updatedAt: past,
    })
  );
  await assertFails(db.collection("user_suspensions").doc("DRIVER_drv_1").delete());

  // 6. Immutable backups
  await assertSucceeds(
    db.collection("platform_backups").doc("backup_1").set({
      trigger: "MANUAL",
      createdByUid: OWNER_UID,
      createdByEmail: OWNER_EMAIL,
      sha256Checksum: "abcdef1234567890abcdef1234567890",
      summary: "Ride: 2, Shop: 3",
      payloadSizeBytes: 256,
      snapshotPayload: "{\"version\":1}",
      createdAt: past,
    })
  );
  await assertFails(
    db.collection("platform_backups").doc("backup_1").update({ summary: "Altered" })
  );
  await assertFails(db.collection("platform_backups").doc("backup_1").delete());
});

test("Super Admin: Audit logs, Login alerts, and Verified Payment Ledger monetary fields are immutable", async () => {
  const db = ownerDb();
  const past = new Date(Date.now() - 5000);

  // Audit logs cannot be updated or deleted even by Owner
  await assertSucceeds(
    db.collection("audit_logs").doc("audit_1").set({
      actorUid: OWNER_UID,
      actorEmail: OWNER_EMAIL,
      actorRole: "OWNER",
      action: "COMMISSION_UPDATE",
      targetType: "PLATFORM_CONTROLS",
      targetId: "global",
      summary: "Updated shop commission to 5%",
      createdAt: past,
    })
  );
  await assertFails(db.collection("audit_logs").doc("audit_1").update({ summary: "Erased" }));
  await assertFails(db.collection("audit_logs").doc("audit_1").delete());

  // Verified Payment Ledger: create succeeds
  await assertSucceeds(
    db.collection("payment_ledger").doc("tx_1").set({
      platform: "KUK_SHOP",
      orderOrBookingId: "KS-100001",
      customerPhoneMasked: "******8899",
      amountInr: 1000.0,
      commissionInr: 50.0,
      netInr: 950.0,
      paymentStatus: "TEST_MODE_SPLIT_AUTHORIZED",
      flaggedSuspicious: false,
      disputeStatus: "NONE",
      disputeNote: "",
      verifiedImmutable: true,
      recordedByUid: OWNER_UID,
      createdAt: past,
      updatedAt: past,
    })
  );

  // Even the verified Owner CANNOT silently edit monetary amount, commission, net, or payment status!
  await assertFails(
    db.collection("payment_ledger").doc("tx_1").update({
      amountInr: 10.0,
      updatedAt: new Date(Date.now() - 500),
    })
  );
  await assertFails(
    db.collection("payment_ledger").doc("tx_1").update({
      commissionInr: 0.0,
      updatedAt: new Date(Date.now() - 500),
    })
  );
  await assertFails(
    db.collection("payment_ledger").doc("tx_1").update({
      paymentStatus: "FAKE_SUCCESS",
      updatedAt: new Date(Date.now() - 500),
    })
  );
  await assertFails(db.collection("payment_ledger").doc("tx_1").delete());

  // Owner CAN update dispute review fields cleanly
  await assertSucceeds(
    db.collection("payment_ledger").doc("tx_1").update({
      flaggedSuspicious: true,
      disputeStatus: "UNDER_REVIEW",
      disputeNote: "Verifying split settlement log",
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("Satish AI Platform: Remote App Config is Owner-write only, Reports & AI Chats enforce strict ownership", async () => {
  const db = ownerDb();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID, {
    email: "alice@example.com",
    email_verified: true,
  }).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID, {
    email: "bob@example.com",
    email_verified: true,
  }).firestore();
  const past = new Date(Date.now() - 5000);

  // 1. Only verified Owner can update app_remote_config/satish_ai
  const configPayload = {
    customAppName: "Satish AI Pro",
    customTagline: "Smart AI, Shop & Ride Platform",
    aiChatEnabled: true,
    voiceEnabled: true,
    imageUploadEnabled: true,
    documentReaderEnabled: true,
    webSearchEnabled: true,
    imageGenEnabled: true,
    mapsEnabled: true,
    adsEnabled: false,
    adBannerLabel: "Sponsored by Tiuni Market Partners",
    defaultAiModel: "gemini-3.8-flash",
    allowDeepModelForFreeUsers: true,
    dailyAiQuotaPerDevice: 120,
    apiStatusMessage: "All AI engines healthy",
    latestVersionCode: 2,
    latestVersionName: "2.0.0",
    minSupportedVersionCode: 1,
    apkDownloadUrl: "https://example.com/satish-ai.apk",
    releaseNotes: "Added PDF reading, Google Search grounding & APK share",
    forceUpdate: false,
    updatedByUid: OWNER_UID,
    updatedByEmail: OWNER_EMAIL,
    updatedAt: past,
  };
  await assertFails(aliceDb.collection("app_remote_config").doc("satish_ai").set({
    ...configPayload,
    updatedByUid: ALICE_UID,
    updatedByEmail: "alice@example.com",
  }));
  await assertSucceeds(db.collection("app_remote_config").doc("satish_ai").set(configPayload));
  await assertSucceeds(aliceDb.collection("app_remote_config").doc("satish_ai").get());
  await assertFails(db.collection("app_remote_config").doc("satish_ai").delete());

  // 2. Signed-in user can submit an OPEN crash/bug report, cannot read others' reports, Owner can resolve
  await assertSucceeds(aliceDb.collection("app_reports").doc("rep_1").set({
    reporterUid: ALICE_UID,
    reporterEmail: "alice@example.com",
    reportType: "BUG",
    appVersionCode: 1,
    deviceModel: "Pixel 8",
    summary: "Slow PDF load on weak 3G",
    stackTracePreview: "",
    status: "OPEN",
    adminNote: "",
    createdAt: past,
    updatedAt: past,
  }));
  await assertFails(bobDb.collection("app_reports").doc("rep_1").get());
  await assertFails(aliceDb.collection("app_reports").get());
  await assertSucceeds(db.collection("app_reports").get());
  await assertSucceeds(db.collection("app_reports").doc("rep_1").update({
    status: "RESOLVED",
    adminNote: "Added 18MB size check & retry prompt",
    updatedAt: new Date(Date.now() - 500),
  }));

  // 3. Persistent AI Chat sessions strictly scoped per user
  await assertSucceeds(aliceDb.collection("users").doc(ALICE_UID).collection("ai_chats").doc("chat_1").set({
    userId: ALICE_UID,
    title: "Dehradun route & weather",
    toolType: "NEWS_RESEARCH",
    modelId: "gemini-3.8-flash",
    messagesJson: "[{\"id\":\"1\",\"isUser\":true,\"text\":\"Hello\"}]",
    createdAt: past,
    updatedAt: past,
  }));
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("ai_chats").get());
  await assertSucceeds(aliceDb.collection("users").doc(ALICE_UID).collection("ai_chats").doc("chat_1").delete());
});

test("Satish Rojgar: Seekers, Employers, Verified Jobs, Applications, Labour Chowk, Scam Reports & Owner Controls", async () => {
  const db = ownerDb();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID, {
    email: "alice@example.com",
    email_verified: true,
  }).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID, {
    email: "bob@example.com",
    email_verified: true,
  }).firestore();
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const past = new Date(Date.now() - 5000);

  // 1. Unauthenticated access to jobs/seekers/employers denied
  await assertFails(unauthDb.collection("rojgar_jobs").where("status", "==", "APPROVED").get());
  await assertFails(unauthDb.collection("rojgar_seekers").doc(ALICE_UID).get());

  // 2. Seeker registration: underage (<18) rejected; valid age>=18 succeeds; Bob cannot read Alice's private seeker doc
  const validSeeker = {
    userId: ALICE_UID,
    fullName: "Ramesh Rawat",
    phone: "9876543210",
    phoneMasked: "+91 ******3210",
    phoneVerified: true,
    phoneVerifiedMethod: "FIREBASE_SMS_OTP",
    allowDirectEmployerContact: false,
    age: 24,
    state: "Uttarakhand",
    district: "Dehradun",
    villageOrCity: "Tiuni",
    lat: 30.9462,
    lng: 77.8477,
    education: "12th Pass",
    experienceYears: 2,
    experienceSummary: "Retail & helper experience",
    skills: ["Electrician", "Helper"],
    expectedSalaryInr: 15000,
    wageType: "MONTHLY",
    maxDistanceKm: 50,
    willingToRelocate: true,
    photoBase64: "",
    blocked: false,
    createdAt: past,
    updatedAt: past,
  };
  await assertFails(aliceDb.collection("rojgar_seekers").doc(ALICE_UID).set({ ...validSeeker, age: 16 }));
  await assertSucceeds(aliceDb.collection("rojgar_seekers").doc(ALICE_UID).set(validSeeker));
  await assertFails(bobDb.collection("rojgar_seekers").doc(ALICE_UID).get());
  await assertFails(aliceDb.collection("rojgar_seekers").doc(ALICE_UID).update({ blocked: true, updatedAt: new Date(Date.now() - 500) }));

  // 3. Employer registration: zeroFeePledge required; Bob cannot self-verify KYC; Owner can verify KYC
  const validEmployer = {
    userId: BOB_UID,
    ownerName: "Mohan Bisht",
    phone: "9811122233",
    phoneMasked: "+91 ******2233",
    phoneVerified: true,
    companyName: "Himalayan Hardware",
    companyAddress: "Main Bazar, Tiuni, Dehradun",
    state: "Uttarakhand",
    district: "Dehradun",
    lat: 30.9465,
    lng: 77.8481,
    workerCategoryNeeded: "Helper",
    kycDocType: "UDYAM",
    kycLast4: "4412",
    kycVerified: false,
    zeroFeePledge: true,
    blocked: false,
    createdAt: past,
    updatedAt: past,
  };
  await assertFails(bobDb.collection("rojgar_employers").doc(BOB_UID).set({ ...validEmployer, zeroFeePledge: false }));
  await assertFails(bobDb.collection("rojgar_employers").doc(BOB_UID).set({ ...validEmployer, kycVerified: true }));
  await assertSucceeds(bobDb.collection("rojgar_employers").doc(BOB_UID).set(validEmployer));
  await assertSucceeds(db.collection("rojgar_employers").doc(BOB_UID).update({ kycVerified: true, updatedAt: new Date(Date.now() - 500) }));

  // 4. Job creation: non-admin employer starts PENDING_APPROVAL; cannot expose phone without sharePhonePublicly=true
  const jobPayload = {
    employerUid: BOB_UID,
    companyName: "Himalayan Hardware",
    ownerName: "Mohan Bisht",
    category: "Helper",
    title: "Shop Counter & Delivery Helper",
    description: "Manage hardware counter and local delivery.",
    address: "Main Bazar, Tiuni, Dehradun",
    villageOrCity: "Tiuni",
    district: "Dehradun",
    state: "Uttarakhand",
    postalCode: "248199",
    lat: 30.9465,
    lng: 77.8481,
    wageType: "MONTHLY",
    salaryInr: 14000,
    openingsCount: 2,
    minAge: 18,
    maxAge: 45,
    educationRequired: "10th Pass",
    skillsRequired: ["Helper", "Retail"],
    workingHours: "9 AM - 6 PM",
    leaveInfo: "Sunday Off",
    accommodationAndFood: "Room Available",
    startDateLabel: "Immediate",
    contactPhoneMasked: "+91 ******2233",
    contactPhone: "",
    sharePhonePublicly: false,
    employerKycVerified: true,
    zeroFeePledge: true,
    status: "PENDING_APPROVAL",
    adminNote: "",
    expiresAtMillis: Date.now() + 30 * 86400000,
    reportCount: 0,
    createdAt: past,
    updatedAt: past,
  };
  await assertFails(bobDb.collection("rojgar_jobs").doc("job_1").set({ ...jobPayload, status: "APPROVED" }));
  await assertFails(bobDb.collection("rojgar_jobs").doc("job_1").set({ ...jobPayload, contactPhone: "9811122233" }));
  await assertSucceeds(bobDb.collection("rojgar_jobs").doc("job_1").set(jobPayload));

  // Pending job invisible to Alice, visible to Employer Bob and Owner; Owner approves job
  await assertFails(aliceDb.collection("rojgar_jobs").doc("job_1").get());
  await assertSucceeds(bobDb.collection("rojgar_jobs").where("employerUid", "==", BOB_UID).get());
  await assertSucceeds(db.collection("rojgar_jobs").doc("job_1").update({
    status: "APPROVED",
    adminNote: "Verified by Satish Kukreti",
    updatedAt: new Date(Date.now() - 400),
  }));
  await assertSucceeds(aliceDb.collection("rojgar_jobs").where("status", "==", "APPROVED").get());

  // 5. Seeker Alice applies for job_1; Employer Bob shortlists & shares phone
  await assertSucceeds(aliceDb.collection("rojgar_applications").doc("app_1").set({
    jobId: "job_1",
    jobTitle: "Shop Counter & Delivery Helper",
    companyName: "Himalayan Hardware",
    employerUid: BOB_UID,
    applicantUid: ALICE_UID,
    applicantName: "Ramesh Rawat",
    applicantAge: 24,
    applicantDistrict: "Dehradun",
    applicantState: "Uttarakhand",
    applicantSkills: ["Helper"],
    applicantEducation: "12th Pass",
    applicantExperience: "2 yrs",
    applicantPhoneMasked: "+91 ******3210",
    applicantPhone: "",
    employerContactPhone: "",
    coverNote: "Ready to join immediately",
    status: "APPLIED",
    employerNote: "",
    createdAt: past,
    updatedAt: past,
  }));
  await assertSucceeds(bobDb.collection("rojgar_applications").doc("app_1").update({
    status: "SHORTLISTED",
    employerContactPhone: "9811122233",
    employerNote: "Visit shop tomorrow 10 AM",
    updatedAt: new Date(Date.now() - 300),
  }));

  // 6. Online Labour Chowk worker + direct hire request + worker accept
  await assertSucceeds(aliceDb.collection("rojgar_labour_workers").doc(ALICE_UID).set({
    userId: ALICE_UID,
    fullName: "Ramesh Rawat",
    category: "Electrician",
    dailyWageInr: 750,
    age: 24,
    experienceYears: 3,
    state: "Uttarakhand",
    district: "Dehradun",
    villageOrCity: "Tiuni",
    lat: 30.9462,
    lng: 77.8477,
    availableToday: true,
    phoneMasked: "+91 ******3210",
    allowEmployerHireContact: true,
    photoBase64: "",
    blocked: false,
    createdAt: past,
    updatedAt: past,
  }));
  await assertSucceeds(bobDb.collection("rojgar_labour_workers").where("availableToday", "==", true).where("blocked", "==", false).get());
  await assertSucceeds(bobDb.collection("rojgar_labour_hires").doc("hire_1").set({
    workerUid: ALICE_UID,
    workerName: "Ramesh Rawat",
    workerCategory: "Electrician",
    employerUid: BOB_UID,
    employerName: "Mohan Bisht",
    workLocation: "Tiuni Main Market",
    lat: 30.9465,
    lng: 77.8481,
    offeredDailyWageInr: 800,
    workDateLabel: "Today",
    workNotes: "Shop wiring check",
    employerPhoneIfShared: "9811122233",
    workerPhoneIfAccepted: "",
    status: "REQUESTED",
    createdAt: past,
    updatedAt: past,
  }));
  await assertSucceeds(aliceDb.collection("rojgar_labour_hires").doc("hire_1").update({
    status: "ACCEPTED",
    workerPhoneIfAccepted: "9876543210",
    updatedAt: new Date(Date.now() - 200),
  }));

  // 7. Scam report & Category & Settings control
  await assertSucceeds(aliceDb.collection("rojgar_reports").doc("rjrep_1").set({
    reporterUid: ALICE_UID,
    targetType: "JOB",
    targetId: "job_1",
    targetTitle: "Shop Counter & Delivery Helper",
    reasonCategory: "MONEY_DEMAND",
    details: "Test scam complaint check",
    status: "OPEN",
    adminResolutionNote: "",
    createdAt: past,
    updatedAt: past,
  }));
  await assertFails(bobDb.collection("rojgar_reports").doc("rjrep_1").get());
  await assertSucceeds(db.collection("rojgar_reports").doc("rjrep_1").update({
    status: "ACTION_TAKEN",
    adminResolutionNote: "Reviewed by Satish Kukreti",
    updatedAt: new Date(Date.now() - 100),
  }));

  await assertFails(aliceDb.collection("rojgar_categories").doc("cat_driver").set({
    nameEn: "Driver",
    nameHi: "ड्राइवर",
    section: "JOB",
    active: true,
    createdByUid: ALICE_UID,
    createdAt: past,
    updatedAt: past,
  }));
  await assertSucceeds(db.collection("rojgar_categories").doc("cat_driver").set({
    nameEn: "Driver",
    nameHi: "ड्राइवर",
    section: "JOB",
    active: true,
    createdByUid: OWNER_UID,
    createdAt: past,
    updatedAt: past,
  }));
  await assertSucceeds(db.collection("rojgar_settings").doc("config").set({
    aiJobSearchEnabled: true,
    labourChowkEnabled: true,
    govtJobsInfoEnabled: true,
    employerPostingEnabled: true,
    scamAlertBannerEn: "Never pay money for any job interview or registration.",
    scamAlertBannerHi: "सावधान: नौकरी के लिए किसी को भी पैसे न दें।",
    updatedByUid: OWNER_UID,
    updatedAt: past,
  }));
  await assertSucceeds(aliceDb.collection("rojgar_settings").doc("config").get());
});

