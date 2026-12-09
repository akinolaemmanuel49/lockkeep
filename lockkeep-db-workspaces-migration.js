use('lockkeep');

const collections = [
  "applications",
  "audit_events",
  "env_secrets",
  "environments",
  "memberships",
  "service_accounts",
  "teams",
];

const dbName = db.getName();

print(`Starting migration in database: ${dbName}`);

for (const collectionName of collections) {
  const collection = db.getCollection(collectionName);

  const result = collection.updateMany(
    { organization_id: { $exists: true } },
    { $rename: { organization_id: "workspace_id" } }
  );

  print(
    `${collectionName}: matched=${result.matchedCount}, modified=${result.modifiedCount}`
  );
}

// Rename the organizations collection to workspaces.
if (
  db.getCollectionNames().includes("organizations") &&
  !db.getCollectionNames().includes("workspaces")
) {
  db.organizations.renameCollection("workspaces");
  print("Renamed organizations collection to workspaces.");
} else if (db.getCollectionNames().includes("workspaces")) {
  print(
    "WARNING: workspaces already exists. Skipped collection rename."
  );
} else {
  print("WARNING: organizations collection does not exist.");
}

print("Migration completed.");