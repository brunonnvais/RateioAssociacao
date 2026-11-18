// Avisos únicos aos administradores sobre o que o comando do servidor fez (tabela avisos_recuperacao_senha, coluna tipo).
// E9.0.1 (DA-79): senha de administrador recuperada. E9.1 (DA-80): usuário criado pelo comando do servidor.
export const NOTICE_KINDS = Object.freeze({
  passwordRecovered: 'senha-recuperada',
  userCreated: 'usuario-criado',
});

export const isNoticeKind = (kind) => Object.values(NOTICE_KINDS).includes(kind);
