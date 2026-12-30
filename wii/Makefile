# Needs devkitPPC and libogc from https://devkitpro.org
ifeq ($(strip $(DEVKITPPC)),)
$(error Set DEVKITPPC in your environment)
endif
include $(DEVKITPPC)/wii_rules

BUILD   := build
OFILES  := $(BUILD)/main.o $(BUILD)/protag.o
CFLAGS   = -O2 -Wall -Wextra $(MACHDEP) -I$(LIBOGC_INC)
LDFLAGS  = $(MACHDEP) -L$(LIBOGC_LIB) -Wl,-Map,$(BUILD)/protag.map

all: boot.dol

boot.dol: $(BUILD)/protag.elf
	elf2dol $< $@

$(BUILD)/protag.elf: $(OFILES)
	$(CC) $(OFILES) $(LDFLAGS) -lwiiuse -lbte -ldi -lfat -logc -lm -o $@

$(BUILD)/%.o: source/%.c source/protag.h
	@mkdir -p $(BUILD)
	$(CC) $(CFLAGS) -c $< -o $@

test:
	@mkdir -p $(BUILD)
	cc -Wall -Wextra -Isource tests/test.c source/protag.c -o $(BUILD)/test && $(BUILD)/test

clean:
	rm -rf $(BUILD) boot.dol

.PHONY: all test clean
