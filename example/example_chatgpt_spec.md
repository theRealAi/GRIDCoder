# NAS Media Library Platform

## Overview

A self-hosted, multi-user media management and streaming platform for a
NAS. It provides a web app/PWA for discovering and playing music and
video, submitting requests for missing content, curator-controlled
ingestion, audit logging, and scheduled catalog backups.

The intended experience is similar to a private Spotify/Jellyfin-style
portal, with controlled access and an approval workflow for adding
media.

## 1. Main application

### User entry and authentication

1.  A user opens the NAS web application or progressive web app (PWA).
2.  The application displays a login screen supporting passkeys and/or
    SSO, with an optional remember-device experience.
3.  The authentication service verifies the user, including a second
    factor where required.
4.  On successful authentication, the server issues a signed JWT or
    establishes an equivalent secure session.
5.  The application resolves the user's role and applies role-based
    access control (RBAC).

### Roles

  -----------------------------------------------------------------------
  Role                                Intended capabilities
  ----------------------------------- -----------------------------------
  Viewer                              Browse, search, view metadata, and
                                      stream permitted media

  Contributor                         Viewer capabilities plus submitting
                                      and tracking media requests

  Curator                             Review requests, approve or reject
                                      them, and initiate or authorize
                                      ingestion
  -----------------------------------------------------------------------

Authorization must be enforced by the server on every API request.
Hiding a UI control is not sufficient security.

### Library home

After authentication and authorization, the user sees a role-aware
library interface with:

-   Music and video browsing
-   Catalog search
-   Item details and metadata
-   Favorites
-   Playback and permitted download actions
-   Request submission and request status, where allowed
-   Curator review tools, for curator accounts

## 2. Catalog search and media playback

The application searches a catalog index rather than scanning the NAS
filesystem for every query.

A typical search uses fuzzy matching across fields such as:

-   Title
-   Artist
-   Year
-   Genre
-   Media type

The index returns matching records, metadata, and the corresponding
media paths.

### When a catalog match exists

1.  Display an item detail page with metadata and available actions.
2.  Verify that the authenticated user is permitted to access the item.
3.  Resolve the media file under an approved NAS share.
4.  Confirm that the file exists and is readable.
5.  Stream the original media or transcode it into a compatible format.
6.  Support bitrate/quality selection where applicable.
7.  Support HTTP Range requests for seeking and resuming playback.
8.  Enforce per-user streaming and download quotas.
9.  Record the playback or download event in the audit log.

Example media roots:

-   `/volume1/music`
-   `/volume1/video`

Example formats include FLAC and MKV.

### Streaming capabilities

  -----------------------------------------------------------------------
  Capability                          Purpose
  ----------------------------------- -----------------------------------
  Transcoding                         Converts media into a format or
                                      codec supported by the client

  Bitrate ladder                      Offers multiple quality levels for
                                      differing bandwidth and device
                                      capabilities

  HTTP Range                          Supports seeking and resuming
                                      interrupted transfers

  Per-user quota                      Limits or accounts for user
                                      streaming/download usage

  Audit logging                       Records user, item, action, and
                                      selected bitrate or quality
  -----------------------------------------------------------------------

### Error handling

Failures should be logged with enough context to diagnose the problem,
without exposing sensitive filesystem paths or internal details to
ordinary users.

Suggested HTTP responses:

  -----------------------------------------------------------------------
  Condition                                              Suggested status
  ------------------------------ ----------------------------------------
  Successful full response                                       `200 OK`

  Successful partial/range                          `206 Partial Content`
  response                       

  Unauthenticated request                              `401 Unauthorized`

  Authenticated but not                                   `403 Forbidden`
  permitted                      

  Catalog item or media file not                          `404 Not Found`
  found                          

  Invalid request or unsupported                     `400 Bad Request` or
  range                                       `416 Range Not Satisfiable`

  Transcoding or internal                     `500 Internal Server Error`
  processing failure             

  Catalog or dependent service                  `503 Service Unavailable`
  temporarily unavailable        
  -----------------------------------------------------------------------

Do not return `200 OK` for failed lookups or failed streams.

## 3. Missing-media request workflow

If a search returns no suitable catalog match, an eligible user can
submit a request.

The request form collects:

-   Title
-   Media type: music or video
-   Source information
-   Desired quality or format
-   Optional notes

Before submission, the application checks for likely duplicates against:

-   Existing catalog entries
-   Open or pending requests

A valid request creates a ticket with a unique ID and an initial status
of `pending`.

The user can view the request's current status and any curator-provided
reason for rejection.

## 4. Request Pipeline

The Request Pipeline is responsible for reviewing and adding approved
content.

### Approval workflow

1.  A curator opens the request review interface.
2.  The curator checks the requested title, source, and quality.
3.  The curator approves or rejects the request.
4.  A rejected request receives a reason and its status is updated.
5.  An approved request proceeds to ingestion.

### Ingestion workflow

For an approved request:

1.  Obtain the approved media file from the authorized source or staging
    location.
2.  Validate the file and its expected media type.
3.  Normalize the filename and destination path.
4.  Place the file in the appropriate NAS share.
5.  Calculate and verify a SHA-256 checksum.
6.  Extract or confirm metadata.
7.  Update the catalog index with fields such as title, artist, year,
    genre, media type, and path.
8.  Trigger a Jellyfin library refresh or scan.
9.  Record the ingestion result in the audit log.
10. Update the request ticket to `completed` and notify the requester.

### Recommended request states

  State          Meaning
  -------------- ------------------------------------------
  `pending`      Awaiting curator review
  `approved`     Approved and waiting for processing
  `processing`   Ingestion or indexing is underway
  `completed`    Available in the library
  `rejected`     Rejected by a curator, with a reason
  `failed`       Processing failed and requires attention

### Asynchronous processing

Ingestion can involve large file transfers, checksum calculations,
metadata extraction, and Jellyfin scans. These operations should run as
background jobs rather than keeping an HTTP request open until the
entire pipeline finishes.

The API should acknowledge the request or approval promptly, return a
ticket/job identifier, and expose status updates separately.

## 5. Nightly Archive and Git Sync

A scheduled maintenance job runs nightly at 02:30.

Cron expression:

``` cron
30 2 * * *
```

### Snapshot contents

The job creates a snapshot containing:

-   Export of the catalog index
-   Audit data, subject to retention and privacy policy
-   A manifest of selected NAS shares
-   File paths, sizes, and SHA-256 checksums in the manifest

The manifest records media inventory; it does not, by itself, back up
the media files.

### Backup workflow

1.  Export the catalog and required metadata.
2.  Generate or update the shares manifest.
3.  Package the snapshot as a TAR archive.
4.  Store the archive under `/volume1/backups/snapshots`.
5.  Apply retention:
    -   Keep 30 daily snapshots.
    -   Keep 12 weekly snapshots.
6.  Commit the versioned metadata and manifests to the local Git
    repository at `/volume1/git`.
7.  Use `nas-bot` as the commit author.
8.  Include the `run_id` and useful run statistics in the commit
    message.
9.  Push to the Gitea instance on the LAN.
10. Verify that the remote HEAD matches the local commit.

If the push fails, retain the local commit, log the failure, alert an
administrator, and retry during a later maintenance window.

### Important backup distinction

Git synchronization is suitable for versioning catalog exports,
manifests, configuration, and selected audit data. It should not be
treated as a backup of the actual media collection unless the media
files themselves are deliberately included.

Maintain an independent backup strategy for irreplaceable media and NAS
data. Consider an off-device or offline copy, and periodically test
restoration.

## 6. Audit logging

Structured events are appended to:

``` text
/volume1/logs/audit.jsonl
```

JSON Lines (JSONL) stores one JSON event per line, making it suitable
for append-oriented event logging and later processing.

### Suggested event categories

-   Successful and failed authentication
-   Playback and download activity
-   Failed catalog lookups
-   Missing or unreadable media
-   Transcoding and streaming failures
-   Request creation and status changes
-   Curator approval and rejection
-   Ingestion results
-   Snapshot and Git synchronization results

A playback/download event should capture, where appropriate:

-   Timestamp
-   User identifier
-   Item identifier
-   Action
-   Selected bitrate or quality
-   Result
-   Correlation/request ID

Avoid recording passwords, authentication tokens, or other secrets.
Apply appropriate access controls and retention to logs because they can
reveal user activity.

Rotate the JSONL log by size or date and ensure rotation does not lose
events during concurrent writes.

## 7. Recommended architecture boundaries

A practical implementation separates responsibilities into these layers:

  -----------------------------------------------------------------------
  Layer                               Responsibility
  ----------------------------------- -----------------------------------
  Web app / PWA                       User interface and client-side
                                      navigation

  Authentication                      Passkey, SSO, 2FA, session/JWT
                                      handling

  Authorization/API                   Role checks, resource permissions,
                                      request validation

  Catalog service                     Search, metadata, item records, and
                                      file references

  Media service                       Playback, transcoding, range
                                      requests, and download limits

  Request service                     Request tickets, deduplication, and
                                      status tracking

  Curator interface                   Review and approval controls

  Ingestion worker                    File validation, naming, checksums,
                                      and catalog updates

  Jellyfin                            Media library scanning and
                                      playback/transcoding integration

  Audit service                       Structured event recording

  Maintenance worker                  Snapshot creation, retention, Git
                                      commit, and push
  -----------------------------------------------------------------------

## 8. Implementation recommendations

### Use Jellyfin for media serving where practical

A strong division of responsibility is to use the custom application
for:

-   Authentication and user-facing workflows
-   Catalog discovery and custom metadata
-   Requests and curator approval
-   Ingestion orchestration
-   Audit and administration

Use Jellyfin for mature media-library and playback capabilities,
including FFmpeg-based transcoding, where its behavior meets the
requirements.

Avoid building a second independent transcoding stack unless there is a
clear requirement Jellyfin cannot satisfy.

### Enforce filesystem boundaries

Never accept an arbitrary filesystem path from a client and pass it
directly to a file-serving process.

The server should resolve media IDs through trusted catalog records,
constrain resolved paths to approved media roots, and reject path
traversal or symlink escapes.

### Make jobs idempotent

Ingestion and backup jobs should be safe to retry. Use stable ticket/job
IDs, checksums, and explicit job states so a retry does not create
duplicate catalog entries or corrupt an existing item.

### Secure the application

-   Use TLS for browser-to-server communication.
-   Store signing keys and service credentials outside source control.
-   Use secure, HTTP-only session cookies where appropriate.
-   Apply CSRF protections when cookie-based authentication is used.
-   Validate authorization on every protected endpoint.
-   Rate-limit authentication and request-submission endpoints.
-   Restrict curator and administrative actions.
-   Keep audit logs protected from ordinary users.
-   Test backup restoration, not just backup creation.

### Correct the original parallel flow

The search and request paths should be conditional, not parallel:

``` text
Authenticate
    |
Resolve role and permissions
    |
Display library
    |
Search catalog
    |
    +-- Match found
    |      |
    |   Authorize item access
    |      |
    |   Resolve and read media
    |      |
    |   Stream / download
    |
    +-- No suitable match
           |
        Show request form
           |
        Validate and deduplicate
           |
        Create pending ticket
           |
        Run Request Pipeline asynchronously
```

The original flow also repeats some failure and request-screen nodes.
Those should be represented once in the implementation specification.

## 9. End-to-end summary

The platform supports four connected operational workflows:

1.  **Discover and consume:** Users authenticate, search the catalog,
    and stream or download authorized media.
2.  **Request and approve:** Users request missing content; curators
    review and decide.
3.  **Ingest and publish:** Approved files are validated, checksummed,
    cataloged, and made visible to Jellyfin.
4.  **Maintain and recover:** Nightly snapshots, Git synchronization,
    audit records, and independent media backups support operational
    continuity.

The central design principle is to keep the custom application focused
on controlled access, discovery, requests, and administration, while
delegating established media-serving capabilities to Jellyfin wherever
practical.
