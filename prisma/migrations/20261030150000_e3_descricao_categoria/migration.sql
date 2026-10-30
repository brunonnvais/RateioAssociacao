-- E3 — descrição da categoria de custo para o cliente (SIGA 13:12-18), usada no demonstrativo (E6). DA-50: ALTER com
-- coluna opcional, preservando as linhas existentes.

-- AlterTable
ALTER TABLE `categorias_custo` ADD COLUMN `descricao_cliente` VARCHAR(80) NULL;
