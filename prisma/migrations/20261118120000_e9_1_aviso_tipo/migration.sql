-- E9.1 (DA-80): o aviso único aos administradores passa a ter tipo — senha recuperada (E9.0.1, DA-79) ou usuário criado pelo
-- comando do servidor. Só acrescenta uma coluna com valor padrão; os avisos que já existem ficam como 'senha-recuperada'.
-- Nada é apagado ou recriado (DA-50).

-- AlterTable
ALTER TABLE `avisos_recuperacao_senha` ADD COLUMN `tipo` VARCHAR(30) NOT NULL DEFAULT 'senha-recuperada';
