pub fn key(value: &str) -> (String, String, String) {
    let lowercase = value.to_lowercase();
    let folded = lowercase.replace('ё', "е");
    (folded, lowercase, value.to_owned())
}

#[cfg(test)]
mod tests {
    use super::key;

    #[test]
    fn sorts_cyrillic_with_yo_after_e_and_case_as_a_tiebreaker() {
        let mut values = [
            "Арбуз",
            "арбуз",
            "Ёж",
            "елка",
            "ёлка",
            "Ель",
            "Жук",
            "Яблоко",
        ];
        values.sort_by_cached_key(|value| key(value));

        assert_eq!(
            values,
            [
                "Арбуз",
                "арбуз",
                "Ёж",
                "елка",
                "ёлка",
                "Ель",
                "Жук",
                "Яблоко"
            ]
        );
    }
}
