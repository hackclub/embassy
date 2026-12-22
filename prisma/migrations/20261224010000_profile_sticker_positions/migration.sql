-- sticker y was a percent of the header card, about half the height of the column it is measured against now
UPDATE "MakerProfile"
SET "stickers" = (
    SELECT jsonb_agg(
        CASE
            WHEN jsonb_typeof(item -> 'y') = 'number'
                THEN jsonb_set(item, '{y}', to_jsonb(round((item ->> 'y')::numeric * 0.5, 2)))
            ELSE item
        END
        ORDER BY place
    )
    FROM jsonb_array_elements("stickers") WITH ORDINALITY AS placed(item, place)
)
WHERE jsonb_typeof("stickers") = 'array' AND "stickers" <> '[]'::jsonb;
