// Chamado pela tarefa agendada com o wscript do Windows: roda a cópia sem abrir janela e devolve o resultado.
// Argumentos: caminho do node.exe e caminho do copiar.mjs.
var a = WScript.Arguments;
var comando = '"' + a(0) + '" "' + a(1) + '" --agendada';
WScript.Quit(new ActiveXObject('WScript.Shell').Run(comando, 0, true));
