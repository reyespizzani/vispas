//! Texto de los mensajes de chat. Es siempre texto plano: aquí no se interpreta ni se escapa
//! HTML, y el cliente lo pinta como texto, nunca como marcado.

use crate::error::ErrorCode;

pub const MAX_CHARS: usize = 240;

/// Deja el mensaje en una sola línea, sin caracteres de control ni invisibles.
/// `None` si no queda nada que leer.
pub fn clean(text: &str) -> Result<Option<String>, ErrorCode> {
    let visible: String = text.chars().filter(|&c| c.is_whitespace() || !is_hidden(c)).collect();
    let line = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() > MAX_CHARS {
        return Err(ErrorCode::ChatTooLong);
    }
    let readable = line.chars().any(|c| c != ' ' && !is_joiner(c));
    Ok(readable.then_some(line))
}

/// Controles, espacios de ancho cero y marcas que invierten el sentido de la escritura.
fn is_hidden(c: char) -> bool {
    c.is_control()
        || matches!(c,
            '\u{00AD}' | '\u{061C}' | '\u{200B}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{206F}' | '\u{FEFF}' | '\u{FFF9}'..='\u{FFFB}')
}

/// Unen o varían el carácter de al lado (emojis, persa…): hacen falta, pero solos no se ven.
fn is_joiner(c: char) -> bool {
    matches!(c, '\u{200C}' | '\u{200D}' | '\u{FE00}'..='\u{FE0F}')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cleaned(text: &str) -> Option<String> {
        clean(text).unwrap()
    }

    #[test]
    fn keeps_plain_text_as_written() {
        for text in ["¡Hola, dedog! 100 % ñandú", "<img src=x onerror=alert(1)> & \"ok\"", "👩‍👩‍👧 ❤️"] {
            assert_eq!(cleaned(text).as_deref(), Some(text));
        }
    }

    #[test]
    fn removes_what_cannot_be_seen() {
        assert_eq!(cleaned("  uno\r\n\tdos\u{2028}tres  ").as_deref(), Some("uno dos tres"));
        assert_eq!(cleaned("a\u{0}b\u{1b}\u{202e}c\u{200b}\u{feff}d").as_deref(), Some("abcd"));
        for empty in ["", " \n\t ", "\u{200b}\u{202e}", "\u{200d}\u{fe0f} \u{200d}"] {
            assert_eq!(cleaned(empty), None, "{empty:?}");
        }
    }

    #[test]
    fn limits_characters_not_bytes() {
        assert_eq!(cleaned(&"ñ".repeat(MAX_CHARS)).unwrap().chars().count(), MAX_CHARS);
        assert_eq!(clean(&"a".repeat(MAX_CHARS + 1)), Err(ErrorCode::ChatTooLong));
        // Los espacios que se descartan no cuentan.
        assert!(clean(&format!("{}a", " ".repeat(500))).is_ok());
    }
}
