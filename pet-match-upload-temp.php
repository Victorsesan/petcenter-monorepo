<?php
require_once __DIR__ . '/admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
// TASK-5b START — Form Hardening requirement #2: server-side max-file-size
// + MIME-type allowlist on the Pet Match reference-image upload. This form
// is a wider, less-trusted public audience than the gated adoption flow
// apply/upload-temp.php was originally built for — that handler enforces a
// looser 10MB cap and also allows PDFs, neither of which pet-match.html's
// own client-side rule (image-only, 5MB) actually wants. Client-side JS
// validation in pet-match/index.html's File Upload Component is not a real
// defense on its own, so this check runs here, before delegating to the
// shared handler, scoped only to this adapter — apply/upload-temp.php
// itself keeps its own 10MB/PDF allowance for the adoption-application
// flow (plus the additive WEBP entries it now carries).
//
// INTEGRATOR CORRECTION (Final Integrator Closure item D.14, governing
// Workers 11/13/21): server-side MIME detection via finfo is authoritative
// and fails closed. The client-supplied $_FILES['file']['type'] is never
// trusted as a fallback — when finfo is unavailable the upload is rejected
// with a configuration error instead of being waved through.
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_FILES['file']) && $_FILES['file']['error'] === UPLOAD_ERR_OK) {
    $pmMaxBytes = 5 * 1024 * 1024; // 5MB — matches pet-match/index.html's maxBytes
    $pmAllowedMime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']; // matches allowedTypes
    $pmAllowedExt = ['jpg', 'jpeg', 'png', 'webp'];

    $pmFile = $_FILES['file'];
    $pmExt = strtolower(pathinfo($pmFile['name'], PATHINFO_EXTENSION));
    $pmMime = function_exists('finfo_open') ? @finfo_file(finfo_open(FILEINFO_MIME_TYPE), $pmFile['tmp_name']) : null;

    $pmRejectMessage = null;
    if ($pmMime === null) {
        $pmRejectMessage = 'Server error: file type verification unavailable.';
    } elseif ($pmFile['size'] > $pmMaxBytes) {
        $pmRejectMessage = 'File too large. Max 5MB.';
    } elseif (!in_array($pmExt, $pmAllowedExt, true) || !in_array($pmMime, $pmAllowedMime, true)) {
        $pmRejectMessage = 'File type not allowed. Use JPG, PNG, or WEBP.';
    }

    if ($pmRejectMessage !== null) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['success' => false, 'message' => $pmRejectMessage]);
        exit;
    }
}
// TASK-5b END

// Task 5 path adapter: reuse the verified public upload handler.
require __DIR__ . '/apply/upload-temp.php';
