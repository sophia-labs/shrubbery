/* Mount a Goo photograph on a die-cut sheet. All RGB values come from the
 * physical print, including the bare paper. The cutter contributes alpha only.
 * cc -O2 deckle.c $(pkg-config --cflags --libs libpng) -o deckle */
#include <png.h>
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
    png_image image = { .version = PNG_IMAGE_VERSION };
    if (argc != 4) {
        fprintf(stderr, "Usage: deckle photo.png cut.raw output.png\n");
        return 2;
    }
    if (!png_image_begin_read_from_file(&image, argv[1])) goto fault;
    image.format = PNG_FORMAT_RGBA;
    if (image.width > 16384 || image.height > 16384) return 1;
    unsigned char *p = malloc(PNG_IMAGE_SIZE(image));
    if (!p) return 1;
    if (!png_image_finish_read(&image, NULL, p, 0, NULL)) goto fault;
    FILE *cut = fopen(argv[2], "rb");
    if (!cut) return 1;
    for (size_t i = 3; i < PNG_IMAGE_SIZE(image); i += 4) {
        int alpha = getc(cut);
        if (alpha == EOF) return 1;
        p[i] = (unsigned char)alpha;
    }
    if (getc(cut) != EOF || ferror(cut) || fclose(cut) != 0) return 1;
    if (!png_image_write_to_file(&image, argv[3], 0, p, 0, NULL)) goto fault;
    free(p);
    png_image_free(&image);
    return 0;
fault:
    fprintf(stderr, "%s\n", image.message);
    return 1;
}
