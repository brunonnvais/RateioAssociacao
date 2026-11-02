-- E5 — DA-17 (Bruno, 02/11/2026): ocorrência do gerador com mais de 72 h exige confirmação explícita no lançamento; a
-- confirmação fica gravada na ocorrência. DA-50: coluna nova com valor padrão, preservando as linhas.

-- AlterTable
ALTER TABLE `gerador_ocorrencias` ADD COLUMN `duracao_confirmada` BOOLEAN NOT NULL DEFAULT false;
