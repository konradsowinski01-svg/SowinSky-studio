/**
 * Wysyłka z Gmaila bez wklejania do okna „Nowa wiadomość”.
 *
 * 1. Wejdź na https://script.google.com, zalogowany na skrzynkę, z której ma wyjść mail.
 * 2. Nowy projekt. Wklej ten kod do Code.gs.
 * 3. Plik → + → HTML. Nazwij plik dokładnie: mail
 * 4. Wklej do niego całą zawartość informacja-dla-klientow.html i zapisz.
 * 5. Po lewej ikona Usługi (+) → Gmail API → Dodaj.
 * 6. Wpisz poniżej swój adres testowy i temat.
 * 7. Wybierz funkcję wyslij, kliknij Uruchom i zatwierdź dostęp do Gmaila.
 * 8. Otwórz maila na iPhonie w ciemnym motywie. Kolory mają zostać granat, pomarańcz i jasne tło.
 */

var ODBIORCA = "twoj-test@gmail.com";
var TEMAT = "Informacja dla klientów";

function wyslij() {
  var html = HtmlService.createHtmlOutputFromFile("mail").getContent();
  var plain =
    "Informacja o współpracy z SowinSky.Studio. Otwórz tę wiadomość w wersji HTML.";
  var raw = zbudujWiadomosc(ODBIORCA, TEMAT, plain, html);
  Gmail.Users.Messages.send({ raw: raw }, "me");
}

function zbudujWiadomosc(doKogo, temat, plain, html) {
  var boundary = "b_" + new Date().getTime();
  var tematB64 = Utilities.base64Encode(temat, Utilities.Charset.UTF_8);
  var plainB64 = zawijaj(Utilities.base64Encode(plain, Utilities.Charset.UTF_8));
  var htmlB64 = zawijaj(Utilities.base64Encode(html, Utilities.Charset.UTF_8));
  var mime = [
    "MIME-Version: 1.0",
    "To: " + doKogo,
    "Subject: =?UTF-8?B?" + tematB64 + "?=",
    "Content-Type: multipart/alternative; boundary=\"" + boundary + "\"",
    "",
    "--" + boundary,
    "Content-Type: text/plain; charset=\"UTF-8\"",
    "Content-Transfer-Encoding: base64",
    "",
    plainB64,
    "--" + boundary,
    "Content-Type: text/html; charset=\"UTF-8\"",
    "Content-Transfer-Encoding: base64",
    "",
    htmlB64,
    "--" + boundary + "--",
  ].join("\r\n");
  return Utilities.base64EncodeWebSafe(mime);
}

function zawijaj(b64) {
  return b64.replace(/(.{76})/g, "$1\r\n");
}
