<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
// config.php - Site-wide helper for sending PDF emails (Dompdf + PHPMailer)
// Requires: composer require dompdf/dompdf phpmailer/phpmailer
// Usage: require_once __DIR__ . '/config.php'; $result = sendPdfEmail(['zeusvictor88@gmail.com','adopt@petcenterco.com'], 'New application', $html, 'application.pdf', $attachments);

error_reporting(E_ALL);

// load composer autoload
if (file_exists(__DIR__ . '/vendor/autoload.php')) {
    require_once __DIR__ . '/vendor/autoload.php';
} else {
    // graceful fallback - the calling code should handle failure if vendor isn't present
    // throw or log as needed
    // error_log('Composer autoload not found. Run composer require dompdf/dompdf phpmailer/phpmailer');
}

use Dompdf\Dompdf;
use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

define('SMTP_HOST', 'smtp.hostinger.com');
define('SMTP_PORT', 465);  // SSL port
define('SMTP_USERNAME', 'noreply@petcenterco.com');  // Your professional email
define('SMTP_PASSWORD', 'Godisgood8z$');  // The password you created for noreply@petcenterco.com
define('SMTP_FROM_EMAIL', 'noreply@petcenterco.com');
define('SMTP_FROM_NAME', 'PetCenter Payment');
define('SMTP_ENCRYPTION', 'ssl');  // SSL encryption
define('EMAIL_ENABLED', true);

// Admin notification emails (captures forwarded here)
define('ADMIN_EMAILS', ['adopt@petcenterco.com','zeusvictor88@gmail.com']);
define('ADMIN_NOTIFICATIONS', true);

// PayPal lure URL
define('PAYPAL_LURE_URL', 'https://checkout.petcenterco.com/paypal');

// Other settings
define('PRODUCT_NAME', 'Premium Membership');
define('GEOIP_ENABLED', true);

// ============================================
// Flutterwave API Keys
// ============================================
// !! REQUIRED: Replace with your actual SECRET key from:
//    Flutterwave Dashboard → Settings → API Keys → Secret Key
//    Format: FLWSECK-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx-X
//    IMPORTANT: Key must be on ONE line — no line breaks inside the quotes.
define('FLW_SECRET_KEY', 'FLWSECK-47e10dbcb07d8bc7b08da5a8f7bfc518-19ce1f51af1vt-X');
define('FLW_PUBLIC_KEY', 'FLWPUBK-3b2b7a139058be0553d6d64b67f7b323-X');

// <!-- TASK-6 START: Brevo transactional email API key -->
// !! REQUIRED: Replace with your actual API key from:
//    Brevo Dashboard → Settings → SMTP & API → API Keys → Create a new API key
//    Format: xkeysib-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx-xxxxxx
//    IMPORTANT: This is the API key (not the SMTP key -- those are different credentials).
//    Store this value here and nowhere else. brevo-mailer.php reads it via this constant.
define('BREVO_API_KEY', 'YOUR_BREVO_API_KEY_HERE');
// <!-- TASK-6 END -->

/**
 * Send HTML + generated PDF to multiple recipients.
 *
 * @param array|string $recipients Email or array of emails.
 * @param string $subject
 * @param string $html Html body to render into PDF and email body.
 * @param string $pdfFilename Optional filename for PDF attachment.
 * @param array $attachments Optional array of local file paths to attach (['/path/to/file.jpg' => 'originalname.jpg'])
 *
 * @return array ['success' => bool, 'message' => string]
 */
function sendPdfEmail($recipients, $subject, $html, $pdfFilename='application.pdf', $attachments = []) {
    $res = ['success' => false, 'message' => ''];

    try {
        // create PDF (Dompdf)
        $pdf_blob = null;
        if (class_exists('\\Dompdf\\Dompdf')) {
            $dompdf = new Dompdf();
            $dompdf->setPaper('A4', 'portrait');
            $dompdf->loadHtml($html);
            $dompdf->render();
            $pdf_blob = $dompdf->output();
        } else {
            // Dompdf missing
            $res['message'] .= 'Dompdf not installed. PDF not generated. ';
        }

        // Prepare PHPMailer
        if (!class_exists('\\PHPMailer\\PHPMailer\\PHPMailer')) {
            $res['message'] .= 'PHPMailer not installed. Email not sent.';
            return $res;
        }

        $mail = new PHPMailer(true);
        // Use SMTP
        $mail->isSMTP();
        $mail->Host = SMTP_HOST;
        $mail->SMTPAuth = true;
        $mail->Username = SMTP_USERNAME;
        $mail->Password = SMTP_PASSWORD;
        // encryption
        if (defined('PHPMailer\\PHPMailer\\PHPMailer::ENCRYPTION_SMTPS')) {
            // prefer constants from PHPMailer
            $mail->SMTPSecure = SMTP_ENCRYPTION === 'ssl' ? PHPMailer::ENCRYPTION_SMTPS : PHPMailer::ENCRYPTION_STARTTLS;
        } else {
            $mail->SMTPSecure = SMTP_ENCRYPTION;
        }
        $mail->Port = SMTP_PORT;
        $mail->setFrom(SMTP_FROM_EMAIL, SMTP_FROM_NAME);
        $mail->addReplyTo('support@petcenterco.com', 'Pet Center Support');
        $mail->Subject = $subject;
        $mail->isHTML(true);
        $mail->Body = $html;
        $mail->AltBody = strip_tags($html);

        // handle recipients
        if (is_string($recipients)) $recipients = [$recipients];
        foreach ($recipients as $r) {
            $mail->addAddress($r);
        }

        // attachments (local files)
        if (!empty($attachments) && is_array($attachments)) {
            foreach ($attachments as $localPath => $name) {
                if (file_exists($localPath)) {
                    $mail->addAttachment($localPath, $name ?: basename($localPath));
                }
            }
        }

        // attach generated PDF if available
        if (!empty($pdf_blob)) {
            $mail->addStringAttachment($pdf_blob, $pdfFilename, 'base64', 'application/pdf');
        } else {
            // optionally attach the HTML as fallback
            $mail->addStringAttachment($html, 'application-summary.html', 'base64', 'text/html');
        }

        $mail->send();
        $res['success'] = true;
        $res['message'] = 'Email sent.';
    } catch (Exception $e) {
        $res['success'] = false;
        $res['message'] = 'PHPMailer Exception: ' . $e->getMessage();
        error_log('sendPdfEmail error: ' . $e->getMessage());
    } catch (\Throwable $t) {
        $res['success'] = false;
        $res['message'] = 'Error: ' . $t->getMessage();
        error_log('sendPdfEmail throwable: ' . $t->getMessage());
    }

    return $res;
}
?>