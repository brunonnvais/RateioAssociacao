-- Revisão independente da E0 (A1): quem gerou a senha provisória de um usuário. Esse usuário nunca decide pedidos de quem
-- gerou (a pessoa que gerou viu a senha). Nulo = senha criada pelo comando inicial ou pela própria pessoa.
ALTER TABLE `users` ADD COLUMN `password_issued_by` VARCHAR(36) NULL;
