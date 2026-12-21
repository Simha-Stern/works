ALTER TABLE emails
  ADD COLUMN plain_text text,
  ADD COLUMN html_text text,
  ADD COLUMN parsing_error text,
  ADD COLUMN sender_detection_method varchar(160),
  ADD COLUMN sender_confidence varchar(32);

ALTER TABLE email_attachments
  ADD COLUMN is_inline boolean NOT NULL DEFAULT false,
  ADD COLUMN content_id varchar(998);
