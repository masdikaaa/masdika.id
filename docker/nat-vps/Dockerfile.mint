ARG BASE_IMAGE=ubuntu:24.04
FROM ${BASE_IMAGE}
ARG MINT_VER=22.3
ARG MINT_CODENAME=zena
ARG UBU_CODENAME=noble
ENV DEBIAN_FRONTEND=noninteractive
RUN case "$MINT_CODENAME" in \
      virginia) MINT_LABEL="21.3 (Virginia)" ;; \
      zena) MINT_LABEL="22.3 (Zena)" ;; \
      *) MINT_LABEL="$MINT_VER ($MINT_CODENAME)" ;; \
    esac && \
    apt-get update -qq -o Acquire::Languages=none && \
    apt-get install -y -qq --no-install-recommends \
      -o Acquire::Languages=none \
      -o Dpkg::Options::="--force-unsafe-io" \
      openssh-server sudo curl wget ca-certificates iproute2 net-tools iputils-ping dnsutils hostname procps nano vim-tiny htop lsof unzip zip tar less git gnupg && \
    mkdir -p /etc/apt/keyrings /etc/apt/sources.list.d /etc/linuxmint && \
    curl -fsSL "http://packages.linuxmint.com/pool/main/l/linuxmint-keyring/linuxmint-keyring_2022.06.21_all.deb" -o /tmp/mint-keyring.deb && \
    dpkg -i /tmp/mint-keyring.deb && \
    rm -f /tmp/mint-keyring.deb && \
    printf 'deb http://packages.linuxmint.com %s main upstream import backport\n\ndeb http://archive.ubuntu.com/ubuntu %s main restricted universe multiverse\ndeb http://archive.ubuntu.com/ubuntu %s-updates main restricted universe multiverse\ndeb http://archive.ubuntu.com/ubuntu %s-backports main restricted universe multiverse\ndeb http://security.ubuntu.com/ubuntu/ %s-security main restricted universe multiverse\n' \
      "$MINT_CODENAME" "$UBU_CODENAME" "$UBU_CODENAME" "$UBU_CODENAME" "$UBU_CODENAME" \
      > /etc/apt/sources.list.d/official-package-repositories.list && \
    rm -f /etc/apt/sources.list /etc/apt/sources.list.d/ubuntu.sources && \
    rm -f /etc/os-release /usr/lib/os-release && \
    printf 'NAME="Linux Mint"\nVERSION="%s"\nID=linuxmint\nID_LIKE="ubuntu debian"\nPRETTY_NAME="Linux Mint %s"\nVERSION_ID="%s"\nHOME_URL="https://www.linuxmint.com/"\nSUPPORT_URL="https://forums.linuxmint.com/"\nBUG_REPORT_URL="http://linuxmint-troubleshooting-guide.readthedocs.io/en/latest/"\nPRIVACY_POLICY_URL="https://www.linuxmint.com/"\nVERSION_CODENAME=%s\nUBUNTU_CODENAME=%s\n' \
      "$MINT_LABEL" "$MINT_VER" "$MINT_VER" "$MINT_CODENAME" "$UBU_CODENAME" > /usr/lib/os-release && \
    ln -s ../usr/lib/os-release /etc/os-release && \
    printf 'RELEASE=%s\nCODENAME=%s\nEDITION="Cinnamon"\nDESCRIPTION="Linux Mint %s"\n' \
      "$MINT_VER" "$MINT_CODENAME" "$MINT_VER" > /etc/linuxmint/info && \
    printf 'DISTRIB_ID=LinuxMint\nDISTRIB_RELEASE=%s\nDISTRIB_CODENAME=%s\nDISTRIB_DESCRIPTION="Linux Mint %s"\n' \
      "$MINT_VER" "$MINT_CODENAME" "$MINT_VER" > /etc/lsb-release && \
    apt-get update -qq -o Acquire::Languages=none && \
    rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb /etc/ssh/ssh_host_*
